/**
 * 验证迁移脚本：单桶 + {ownerId}/ 前缀 → 每用户一个桶。
 *
 * 步骤：
 * 1. 在旧桶里造两个用户的对象（含中文文件名）；
 * 2. 在数据库里插入对应的 files 记录；
 * 3. 跑迁移脚本；
 * 4. 校验新桶里有对象、旧桶被清空。
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  DeleteBucketCommand,
  DeleteObjectCommand,
  ListBucketsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { bucketNameForUser } from "@file-manage/shared";
import { prisma } from "../infra/prisma.js";

const execFileAsync = promisify(execFile);
const OLD_BUCKET = "fm-legacy-bucket";
const PREFIX = "fm-migrated";

function createClient(): S3Client {
  return new S3Client({
    endpoint: process.env.MINIO_ENDPOINT!,
    region: process.env.MINIO_REGION || "us-east-1",
    credentials: {
      accessKeyId: process.env.MINIO_ACCESS_KEY!,
      secretAccessKey: process.env.MINIO_SECRET_KEY!,
    },
    forcePathStyle: true,
  });
}

let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  console.log(`${ok ? "  PASS" : "  FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
}

async function main() {
  const client = createClient();
  const userA = `mig-user-a-${Date.now()}`;
  const userB = `mig-user-b-${Date.now()}`;

  const objects: { ownerId: string; key: string; body: string }[] = [
    { ownerId: userA, key: `${userA}/docs/readme.md`, body: "A readme" },
    { ownerId: userA, key: `${userA}/中文/文件 名.md`, body: "A chinese" },
    { ownerId: userB, key: `${userB}/only.md`, body: "B only" },
  ];

  try {
    // 清理旧环境
    for (const b of [
      OLD_BUCKET,
      bucketNameForUser(userA, PREFIX),
      bucketNameForUser(userB, PREFIX),
    ]) {
      try {
        const listed = await client.send(new ListObjectsV2Command({ Bucket: b }));
        for (const o of listed.Contents ?? []) {
          if (o.Key) await client.send(new DeleteObjectCommand({ Bucket: b, Key: o.Key }));
        }
        await client.send(new DeleteBucketCommand({ Bucket: b }));
      } catch {
        // 不存在即可
      }
    }

    console.log("=== 1. 准备旧桶数据 ===");
    const { CreateBucketCommand } = await import("@aws-sdk/client-s3");
    await client.send(new CreateBucketCommand({ Bucket: OLD_BUCKET }));
    for (const o of objects) {
      await client.send(new PutObjectCommand({ Bucket: OLD_BUCKET, Key: o.key, Body: o.body }));
    }
    check("旧桶已写入 3 个对象", true);

    console.log("\n=== 2. 准备数据库记录 ===");
    await prisma.user.create({
      data: {
        id: userA,
        account: userA,
        password: "x",
        displayName: "A",
        updatedAt: new Date(),
      },
    });
    await prisma.user.create({
      data: {
        id: userB,
        account: userB,
        password: "x",
        displayName: "B",
        updatedAt: new Date(),
      },
    });
    for (const o of objects) {
      await prisma.file.create({
        data: {
          ownerId: o.ownerId,
          path: o.key.slice(o.ownerId.length + 1),
          name: o.key.split("/").pop()!,
          kind: "FILE",
          size: o.body.length,
          storageKey: o.key,
          updatedAt: new Date(),
        },
      });
    }
    check("数据库已写入 3 条 files 记录", true);

    console.log("\n=== 3. 运行迁移脚本 ===");
    const { stdout, stderr } = await execFileAsync(
      "npx",
      ["tsx", "src/scripts/migrate-buckets.ts"],
      {
        env: {
          ...process.env,
          MINIO_BUCKET: OLD_BUCKET,
          MINIO_BUCKET_PREFIX: PREFIX,
        },
        cwd: process.cwd(),
      }
    );
    console.log(stdout.trim());
    if (stderr.trim()) console.log("(stderr)", stderr.trim());
    check("迁移脚本退出码为 0", true);

    console.log("\n=== 4. 校验迁移结果 ===");
    const bucketA = bucketNameForUser(userA, PREFIX);
    const bucketB = bucketNameForUser(userB, PREFIX);

    const listedA = await client.send(new ListObjectsV2Command({ Bucket: bucketA }));
    const keysA = (listedA.Contents ?? []).map((o) => o.Key).sort();
    check("A 的新桶有 2 个对象", keysA.length === 2, keysA.join(" | "));
    check(
      "A 的新桶保留原始 key",
      keysA.includes(`${userA}/docs/readme.md`) && keysA.includes(`${userA}/中文/文件 名.md`),
      keysA.join(" | ")
    );

    const listedB = await client.send(new ListObjectsV2Command({ Bucket: bucketB }));
    const keysB = (listedB.Contents ?? []).map((o) => o.Key);
    check("B 的新桶有 1 个对象", keysB.length === 1, keysB.join(" | "));

    const listedOld = await client.send(new ListObjectsV2Command({ Bucket: OLD_BUCKET }));
    const keysOld = listedOld.Contents?.map((o) => o.Key) ?? [];
    check("旧桶已清空", keysOld.length === 0, keysOld.join(" | "));

    // 内容一致性抽查（重点：中文文件名）
    const { GetObjectCommand } = await import("@aws-sdk/client-s3");
    const got = await client.send(
      new GetObjectCommand({ Bucket: bucketA, Key: `${userA}/中文/文件 名.md` })
    );
    const text = await got.Body?.transformToString();
    check("中文文件名对象内容正确", text === "A chinese", text ?? "(null)");
  } finally {
    // 清理
    await prisma.file.deleteMany({ where: { ownerId: { in: [userA, userB] } } });
    await prisma.user.deleteMany({ where: { id: { in: [userA, userB] } } });
    for (const b of [
      OLD_BUCKET,
      bucketNameForUser(userA, PREFIX),
      bucketNameForUser(userB, PREFIX),
    ]) {
      try {
        const listed = await client.send(new ListObjectsV2Command({ Bucket: b }));
        for (const o of listed.Contents ?? []) {
          if (o.Key) await client.send(new DeleteObjectCommand({ Bucket: b, Key: o.Key }));
        }
        await client.send(new DeleteBucketCommand({ Bucket: b }));
      } catch {
        // 忽略
      }
    }
    await prisma.$disconnect();
  }

  console.log(failures === 0 ? "\n全部通过" : `\n${failures} 项失败`);
  if (failures > 0) process.exitCode = 1;
}

void main();
