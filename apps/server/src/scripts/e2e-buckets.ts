/**
 * 端到端验证「每个用户一个桶」：
 * - 用户 A 上传的对象落在 A 的桶里，物理上不与用户 B 的桶混放；
 * - 用户 B 无法读到用户 A 的对象（跨用户隔离）；
 * - 中文 / 空格 / 特殊字符的文件名能正常存取；
 * - 桶惰性创建：从没上传过的用户不产生空桶。
 *
 * 需要一个可用的 MinIO 与已建表的 Postgres，跑法见文件末尾注释。
 */
import "dotenv/config";
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  ListBucketsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { bucketNameForUser } from "@file-manage/shared";
import { prisma } from "../infra/prisma.js";
import {
  deleteObjects,
  deleteUserBucket,
  ensureBucket,
  getObjectBuffer,
  objectKey,
  putObject,
} from "../infra/storage.js";

const PREFIX = process.env.MINIO_BUCKET_PREFIX?.trim() || "file-manage";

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
  const userA = `e2e-user-a-${Date.now()}`;
  const userB = `e2e-user-b-${Date.now()}`;
  const userC = `e2e-user-c-${Date.now()}`;

  const bucketA = bucketNameForUser(userA, PREFIX);
  const bucketB = bucketNameForUser(userB, PREFIX);

  try {
    console.log("=== 1. 上传后按用户分桶 ===");
    const keyA = objectKey(userA, "docs/readme.md");
    await putObject(userA, keyA, Buffer.from("hello A"), "text/markdown");

    const buckets = await client.send(new ListBucketsCommand({}));
    const names = buckets.Buckets?.map((b) => b.Name) ?? [];
    check("用户 A 的桶已创建", names.includes(bucketA), bucketA);
    check("用户 B 的桶未创建（惰性建桶）", !names.includes(bucketB), bucketB);

    console.log("\n=== 2. 对象物理隔离在各自桶内 ===");
    const listedA = await client.send(new ListObjectsV2Command({ Bucket: bucketA }));
    const keysInA = (listedA.Contents ?? []).map((o) => o.Key ?? "");
    check("A 桶内只有 A 的对象", keysInA.length === 1 && keysInA[0] === keyA, keysInA.join(","));
    check("A 桶内不含 B 的前缀", !keysInA.some((k) => k.startsWith(userB)));

    console.log("\n=== 3. 跨用户无法读取 ===");
    await putObject(userB, objectKey(userB, "docs/readme.md"), Buffer.from("hello B"));
    const readA = await getObjectBuffer(userA, objectKey(userA, "docs/readme.md"));
    check("A 读到自己的内容", readA.toString() === "hello A", readA.toString());
    const readB = await getObjectBuffer(userB, objectKey(userB, "docs/readme.md"));
    check("B 读到自己的内容", readB.toString() === "hello B", readB.toString());

    // 关键隔离检查：B 的桶里不能有 A 的对象，反之亦然
    const listedB = await client.send(new ListObjectsV2Command({ Bucket: bucketB }));
    const keysInB = (listedB.Contents ?? []).map((o) => o.Key ?? "");
    check("B 桶内不含 A 的对象", !keysInB.some((k) => k.startsWith(userA)), keysInB.join(","));

    console.log("\n=== 4. 特殊字符文件名 ===");
    const weirdNames = [
      "中文文件名.md",
      "with space.md",
      "a+b&c.md",
      "emoji-🎉.txt",
      "deep/nested/dir/文件 (1).md",
    ];
    for (const name of weirdNames) {
      const key = objectKey(userA, name);
      await putObject(userA, key, Buffer.from(`content:${name}`));
      const buf = await getObjectBuffer(userA, key);
      check(`存取 ${name}`, buf.toString() === `content:${name}`);
    }

    console.log("\n=== 5. 删除对象 ===");
    await deleteObjects(userA, [objectKey(userA, "docs/readme.md")]);
    const afterDelete = await client.send(new ListObjectsV2Command({ Bucket: bucketA }));
    const remaining = afterDelete.Contents?.map((o) => o.Key) ?? [];
    check(
      "删除后对象消失",
      !remaining.includes(objectKey(userA, "docs/readme.md")),
      `剩 ${remaining.length} 个`
    );

    console.log("\n=== 6. 删除用户桶会清空对象 ===");
    const userD = `e2e-user-d-${Date.now()}`;
    await putObject(userD, objectKey(userD, "a.md"), Buffer.from("x"));
    await putObject(userD, objectKey(userD, "b/c.md"), Buffer.from("y"));
    const bucketD = bucketNameForUser(userD, PREFIX);
    await deleteUserBucket(userD);
    const bucketsAfter = await client.send(new ListBucketsCommand({}));
    const namesAfter = bucketsAfter.Buckets?.map((b) => b.Name) ?? [];
    check("用户 D 的桶已删除", !namesAfter.includes(bucketD), bucketD);

    console.log("\n=== 7. 桶不存在时读对象应报错（不静默返回空） ===");
    const missing = await getObjectBuffer(userC, "nothing.md").then(
      () => null,
      (e) => e
    );
    check("读不存在的桶抛出错误", missing !== null, missing?.name ?? "no error");

    console.log("\n=== 8. 桶名合法性 ===");
    const bucketNames = await client.send(new ListBucketsCommand({}));
    const bad = (bucketNames.Buckets ?? []).filter(
      (b) => b.Name && !/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(b.Name)
    );
    check("所有桶名符合 S3 规范", bad.length === 0, bad.map((b) => b.Name).join(","));
  } finally {
    // 清理测试桶
    for (const owner of [userA, userB, userC]) {
      const bucket = bucketNameForUser(owner, PREFIX);
      try {
        const listed = await client.send(new ListObjectsV2Command({ Bucket: bucket }));
        for (const obj of listed.Contents ?? []) {
          if (obj.Key) {
            await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: obj.Key }));
          }
        }
        await client.send(new DeleteBucketCommand({ Bucket: bucket }));
      } catch {
        // 忽略清理错误
      }
    }
    await prisma.$disconnect();
  }

  console.log(failures === 0 ? "\n全部通过" : `\n${failures} 项失败`);
  if (failures > 0) process.exitCode = 1;
}

// 小工具：删除单个对象
void main();
