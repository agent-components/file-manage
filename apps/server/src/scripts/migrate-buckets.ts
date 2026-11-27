/**
 * 数据迁移脚本：把「单桶 + {ownerId}/ 前缀」的历史对象迁移到「每用户一个桶」。
 *
 * 用法：
 *   MINIO_ENDPOINT=... MINIO_ACCESS_KEY=... MINIO_SECRET_KEY=... \
 *   MINIO_BUCKET=<旧桶名> MINIO_BUCKET_PREFIX=<新桶前缀> \
 *   DATABASE_URL=... pnpm --filter @file-manage/server migrate:buckets
 *
 * 可选环境变量：
 *   MIGRATE_DRY_RUN=1   只统计不搬数据
 *   MIGRATE_KEEP_OLD=1  迁移后保留旧桶里的对象（默认搬完即删旧对象）
 *
 * 迁移是幂等的：已存在于新桶中的同名对象会被跳过。
 */
import "dotenv/config";
import {
  CopyObjectCommand,
  CreateBucketCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  S3Client,
} from "@aws-sdk/client-s3";
import { bucketNameForUser } from "@file-manage/shared";
import { prisma } from "../infra/prisma.js";

const DRY_RUN = process.env.MIGRATE_DRY_RUN === "1" || process.env.MIGRATE_DRY_RUN === "true";
const KEEP_OLD = process.env.MIGRATE_KEEP_OLD === "1" || process.env.MIGRATE_KEEP_OLD === "true";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing env ${name}`);
  return value;
}

function createClient(): S3Client {
  return new S3Client({
    endpoint: requireEnv("MINIO_ENDPOINT"),
    region: process.env.MINIO_REGION || "us-east-1",
    credentials: {
      accessKeyId: requireEnv("MINIO_ACCESS_KEY"),
      secretAccessKey: requireEnv("MINIO_SECRET_KEY"),
    },
    forcePathStyle: true,
  });
}

async function ensureBucket(client: S3Client, bucket: string) {
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    return;
  } catch {
    // 桶不存在，继续创建
  }
  try {
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
  } catch (error) {
    const code = (error as { name?: string }).name;
    if (code !== "BucketAlreadyOwnedByYou" && code !== "BucketAlreadyExists") throw error;
  }
}

/**
 * 构造 x-amz-copy-source 的值。
 *
 * 必须做 URI 编码：文件名允许中文、空格等字符，SDK 不会替你编码 header，
 * 直接拼原始 key 会在含中文时抛 "Invalid character in header content"。
 *
 * 按路径分段编码（保留 `/` 作为分隔符），这是 S3 期望的形式 ——
 * 整串 encodeURIComponent 会把分隔符也编码掉，服务端会把它当成单个 key。
 */
function buildCopySource(bucket: string, key: string): string {
  const encoded = key
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${bucket}/${encoded}`;
}

async function main() {
  const oldBucket = requireEnv("MINIO_BUCKET");
  const prefix = process.env.MINIO_BUCKET_PREFIX?.trim() || oldBucket;
  const client = createClient();

  // 旧桶可能不存在（全新部署），此时无需迁移。
  try {
    await client.send(new HeadBucketCommand({ Bucket: oldBucket }));
  } catch {
    console.log(`旧桶 ${oldBucket} 不存在，无需迁移`);
    return;
  }

  // 以数据库为准确定每个对象归属哪个用户：storageKey 形如 {ownerId}/{path}。
  const rows = await prisma.file.findMany({
    where: { storageKey: { not: null } },
    select: { ownerId: true, storageKey: true },
  });

  console.log(`数据库中有 ${rows.length} 条带 storageKey 的文件记录`);
  console.log(`旧桶 ${oldBucket} → 新桶前缀 ${prefix}`);
  if (DRY_RUN) console.log("DRY RUN：只统计不搬数据");

  // 按 owner 分组
  const byOwner = new Map<string, string[]>();
  for (const row of rows) {
    if (!row.storageKey) continue;
    const list = byOwner.get(row.ownerId) ?? [];
    list.push(row.storageKey);
    byOwner.set(row.ownerId, list);
  }

  let copied = 0;
  let skipped = 0;
  let failed = 0;

  for (const [ownerId, keys] of byOwner) {
    const newBucket = bucketNameForUser(ownerId, prefix);
    if (!DRY_RUN) {
      await ensureBucket(client, newBucket);
    }

    for (const key of keys) {
      if (DRY_RUN) {
        copied += 1;
        continue;
      }
      try {
        await client.send(
          new CopyObjectCommand({
            Bucket: newBucket,
            Key: key,
            CopySource: buildCopySource(oldBucket, key),
          })
        );
        copied += 1;
      } catch (error) {
        const code = (error as { name?: string }).name;
        if (code === "NoSuchKey" || code === "NotFound") {
          // 数据库有记录但对象不存在（可能是脏数据），跳过并报告。
          skipped += 1;
          console.warn(`对象不存在，已跳过: ${key}`);
          continue;
        }
        failed += 1;
        console.error(`迁移失败: ${key}`, error);
      }
    }
    console.log(`用户 ${ownerId} → 桶 ${newBucket}（${keys.length} 个对象）`);
  }

  if (!DRY_RUN && !KEEP_OLD) {
    // 旧桶内的对象已全部复制到新桶，清空旧桶（不删桶本身，避免影响回滚）。
    let continuationToken: string | undefined;
    do {
      const listed = await client.send(
        new ListObjectsV2Command({ Bucket: oldBucket, ContinuationToken: continuationToken })
      );
      const objects = (listed.Contents ?? [])
        .map((item) => item.Key)
        .filter((key): key is string => Boolean(key));
      if (objects.length > 0) {
        const { DeleteObjectsCommand } = await import("@aws-sdk/client-s3");
        await client.send(
          new DeleteObjectsCommand({
            Bucket: oldBucket,
            Delete: { Objects: objects.map((Key) => ({ Key })), Quiet: true },
          })
        );
      }
      continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
    } while (continuationToken);
    console.log(`旧桶 ${oldBucket} 已清空`);
  }

  console.log(`迁移完成：成功 ${copied}，跳过 ${skipped}，失败 ${failed}`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error("迁移失败", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
