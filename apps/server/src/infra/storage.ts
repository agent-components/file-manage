import {
  DeleteObjectsCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing env ${name}`);
  return value;
}

let client: S3Client | null = null;

export function getBucket() {
  return requireEnv("MINIO_BUCKET");
}

export function getS3Client() {
  if (client) return client;
  client = new S3Client({
    endpoint: requireEnv("MINIO_ENDPOINT"),
    region: process.env.MINIO_REGION || "us-east-1",
    credentials: {
      accessKeyId: requireEnv("MINIO_ACCESS_KEY"),
      secretAccessKey: requireEnv("MINIO_SECRET_KEY"),
    },
    forcePathStyle: true,
  });
  return client;
}

/**
 * 桶分配策略 —— 所有对象存储操作都必须经由这里决定 Bucket。
 *
 * 当前策略：单桶 + `{ownerId}/` 前缀隔离。
 *
 * 之所以把桶的解析收敛到这一个函数，是为了将来出现"桶级能力差异"时
 * （每租户独立 KMS 密钥 / 独立 ILM 保留策略 / 跨区域分布 / 物理隔离要求）
 * 可以在这里按 ownerId 分档路由，而不必改动业务层与数据库结构。
 *
 * 约束：分配必须是**确定性**的 —— 同一个 ownerId 永远解析到同一个桶。
 * 这样 `File.storageKey` 只需存对象 key，配合 ownerId 即可还原出完整位置，
 * 无需在表里新增 bucket 列。
 */
export function resolveBucket(ownerId: string): string {
  return getBucket();
}

/** 对象存储 key：{ownerId}/{path} */
export function objectKey(ownerId: string, filePath: string) {
  return `${ownerId}/${filePath}`;
}

export async function putObject(
  ownerId: string,
  key: string,
  body: Buffer | Uint8Array,
  contentType?: string
) {
  await getS3Client().send(
    new PutObjectCommand({
      Bucket: resolveBucket(ownerId),
      Key: key,
      Body: body,
      ContentType: contentType,
    })
  );
}

export async function getObjectBuffer(ownerId: string, key: string): Promise<Buffer> {
  const res = await getS3Client().send(
    new GetObjectCommand({
      Bucket: resolveBucket(ownerId),
      Key: key,
    })
  );
  const bytes = await res.Body?.transformToByteArray();
  if (!bytes) throw new Error(`Empty object: ${key}`);
  return Buffer.from(bytes);
}

export async function deleteObjects(ownerId: string, keys: string[]) {
  if (keys.length === 0) return;
  const bucket = resolveBucket(ownerId);
  // S3 DeleteObjects max 1000
  for (let i = 0; i < keys.length; i += 1000) {
    const chunk = keys.slice(i, i + 1000);
    await getS3Client().send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: {
          Objects: chunk.map((Key) => ({ Key })),
          Quiet: true,
        },
      })
    );
  }
}
