import { createHash } from "node:crypto";
import type { Readable } from "node:stream";
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { bucketNameForUser } from "@file-manage/shared";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing env ${name}`);
  return value;
}

let client: S3Client | null = null;
let uploadClient: S3Client | null = null;

function s3Options(streaming: boolean) {
  return {
    endpoint: requireEnv("MINIO_ENDPOINT"),
    region: process.env.MINIO_REGION || "us-east-1",
    credentials: {
      accessKeyId: requireEnv("MINIO_ACCESS_KEY"),
      secretAccessKey: requireEnv("MINIO_SECRET_KEY"),
    },
    forcePathStyle: true,
    // 流式 PutObject 若走默认校验，会被包成 aws-chunked，对象存储按 Content-Length 收不下来。
    // 删除等小请求仍用默认校验，部分兼容实现要求 Content-MD5。
    ...(streaming
      ? {
          requestChecksumCalculation: "WHEN_REQUIRED" as const,
          responseChecksumValidation: "WHEN_REQUIRED" as const,
        }
      : {}),
  };
}

export function getS3Client() {
  if (client) return client;
  client = new S3Client(s3Options(false));
  // 兼容要求 Content-MD5 的对象存储。流式上传不走这个客户端，避免为了校验把正文读进内存。
  client.middlewareStack.add(
    (next) => async (args) => {
      const request = args.request as { body?: unknown; headers?: Record<string, string> };
      const body = request.body;
      if (request.headers && (typeof body === "string" || Buffer.isBuffer(body))) {
        request.headers["content-md5"] = createHash("md5").update(body).digest("base64");
      }
      return next(args);
    },
    { step: "finalizeRequest", name: "contentMd5ForCompatibleStores" }
  );
  return client;
}

function getUploadClient() {
  if (uploadClient) return uploadClient;
  uploadClient = new S3Client(s3Options(true));
  return uploadClient;
}

/**
 * 共享桶模式：设置 MINIO_BUCKET 后所有用户共用一个桶，用 `ownerId/` key 前缀隔离。
 * 不设置时按用户惰性建桶（需要 S3 凭据具备 CreateBucket 权限）。
 */
export function getSharedBucket(): string | null {
  return process.env.MINIO_BUCKET?.trim() || null;
}

/**
 * 桶名前缀（仅按用户建桶时使用）：
 * 优先取 MINIO_BUCKET_PREFIX，未设置时回退到 MINIO_BUCKET（兼容旧配置）。
 */
export function getBucketPrefix(): string {
  const raw = process.env.MINIO_BUCKET_PREFIX?.trim() || process.env.MINIO_BUCKET?.trim();
  return raw || "file-manage";
}

/**
 * 用户实际写入的桶名。
 *
 * 共享桶模式下固定返回 MINIO_BUCKET；否则由 ownerId 确定性推导，
 * 因此无需在数据库里额外存 bucket 列。命名规则见 `@file-manage/shared` 的
 * `bucketNameForUser`。
 */
export function bucketNameFor(ownerId: string): string {
  return getSharedBucket() ?? bucketNameForUser(ownerId, getBucketPrefix());
}

/** 已确认存在的桶，避免每次写操作都打一次 HeadBucket。 */
const readyBuckets = new Set<string>();

async function bucketExists(bucket: string): Promise<boolean> {
  try {
    await getS3Client().send(new HeadBucketCommand({ Bucket: bucket }));
    return true;
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 404) return false;
    throw error;
  }
}

/**
 * 确保用户的桶存在并返回桶名（写路径用）。
 *
 * 桶按需惰性创建：用户第一次上传文件时才建桶，避免为从未存过文件的用户
 * 留下空桶。兼容多副本并发创建 —— 并发下 CreateBucket 可能抛
 * BucketAlreadyOwnedByYou / BucketAlreadyExists，都视为成功。
 */
export async function ensureBucket(ownerId: string): Promise<string> {
  const bucket = bucketNameFor(ownerId);
  if (readyBuckets.has(bucket)) return bucket;

  // 共享桶需提前在控制台创建，这里只校验存在性，不做建桶。
  if (getSharedBucket()) {
    if (!(await bucketExists(bucket))) {
      throw new Error(`共享存储桶不存在：${bucket}，请先在对象存储中创建`);
    }
    readyBuckets.add(bucket);
    return bucket;
  }

  if (!(await bucketExists(bucket))) {
    try {
      await getS3Client().send(new CreateBucketCommand({ Bucket: bucket }));
    } catch (error) {
      const code = (error as { name?: string }).name;
      if (code !== "BucketAlreadyOwnedByYou" && code !== "BucketAlreadyExists") throw error;
    }
  }

  readyBuckets.add(bucket);
  return bucket;
}

/**
 * 对象的存储位置：桶 + key。
 *
 * 桶已经按用户隔离，key 里的 ownerId 前缀在物理上已冗余；这里保留是为了
 * 让已有的 storageKey 记录继续有效（无需迁移历史数据），同时为将来切回
 * 共享桶留下退路。
 */
export function objectKey(ownerId: string, filePath: string) {
  return `${ownerId}/${filePath}`;
}

/**
 * 把可读流按已知长度写入对象。调用方负责供流；这里不把内容读进内存。
 * 桶必须事先存在：流只能读一次，写到一半不能像 Buffer 那样重试。
 */
export async function putObjectStream(
  ownerId: string,
  key: string,
  body: Readable,
  contentLength: number,
  contentType?: string
) {
  const bucket = await ensureBucket(ownerId);
  await getUploadClient().send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentLength: contentLength,
      ContentType: contentType,
    })
  );
}

export async function putObject(
  ownerId: string,
  key: string,
  body: Buffer | Uint8Array,
  contentType?: string
) {
  const bucket = await ensureBucket(ownerId);
  const send = () =>
    getS3Client().send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      })
    );

  try {
    await send();
  } catch (error) {
    // 桶被外部删掉后缓存会失效，失效一次并重建后重试。
    if ((error as { name?: string }).name !== "NoSuchBucket") throw error;
    readyBuckets.delete(bucket);
    const recreated = await ensureBucket(ownerId);
    await getS3Client().send(
      new PutObjectCommand({
        Bucket: recreated,
        Key: key,
        Body: body,
        ContentType: contentType,
      })
    );
  }
}

export async function getObjectBuffer(ownerId: string, key: string): Promise<Buffer> {
  // 读路径不建桶：桶不存在说明文件也不存在，让底层报 NoSuchBucket/NoSuchKey。
  const opened = await openObjectStream(ownerId, key);
  const bytes = await opened.body.transformToByteArray();
  if (!bytes) throw new Error(`Empty object: ${key}`);
  return Buffer.from(bytes);
}

type SdkReadable = Readable & {
  transformToByteArray: () => Promise<Uint8Array>;
};

export type ObjectStream = {
  body: SdkReadable;
  contentLength?: number;
  contentRange?: string;
};

/**
 * 按可选的 S3 Range（如 `bytes=0-1023`）打开对象流。
 * 读路径不建桶：桶不存在说明文件也不存在，让底层报 NoSuchBucket/NoSuchKey。
 */
export async function openObjectStream(
  ownerId: string,
  key: string,
  range?: string
): Promise<ObjectStream> {
  const bucket = bucketNameFor(ownerId);
  const res = await getS3Client().send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      Range: range,
    })
  );
  if (!res.Body) throw new Error(`Empty object: ${key}`);
  return {
    body: res.Body as ObjectStream["body"],
    contentLength: res.ContentLength,
    contentRange: res.ContentRange,
  };
}

export async function deleteObjects(ownerId: string, keys: string[]) {
  if (keys.length === 0) return;
  const bucket = bucketNameFor(ownerId);
  // S3 DeleteObjects max 1000
  for (let i = 0; i < keys.length; i += 1000) {
    const chunk = keys.slice(i, i + 1000);
    try {
      await getS3Client().send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: {
            Objects: chunk.map((Key) => ({ Key })),
            Quiet: true,
          },
        })
      );
    } catch (error) {
      // 桶不存在说明对象也不存在，视为删除成功。
      if ((error as { name?: string }).name !== "NoSuchBucket") throw error;
      return;
    }
  }
}

/**
 * 删除用户桶及其全部对象。
 *
 * 删桶前必须先清空对象（S3 不允许删非空桶），所以这里先分页列举再批量删除。
 * 用于账号注销 / 数据清理场景。
 */
export async function deleteUserBucket(ownerId: string): Promise<void> {
  const shared = getSharedBucket();
  if (shared) {
    // 共享桶不能删桶，只清理该用户前缀下的对象。
    let continuationToken: string | undefined;
    do {
      const listed = await getS3Client().send(
        new ListObjectsV2Command({
          Bucket: shared,
          Prefix: `${ownerId}/`,
          ContinuationToken: continuationToken,
        })
      );
      const objects = (listed.Contents ?? [])
        .map((item) => item.Key)
        .filter((key): key is string => Boolean(key));

      for (let i = 0; i < objects.length; i += 1000) {
        await getS3Client().send(
          new DeleteObjectsCommand({
            Bucket: shared,
            Delete: { Objects: objects.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true },
          })
        );
      }

      continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
    } while (continuationToken);
    return;
  }

  const bucket = bucketNameFor(ownerId);

  try {
    let continuationToken: string | undefined;
    do {
      const listed = await getS3Client().send(
        new ListObjectsV2Command({
          Bucket: bucket,
          ContinuationToken: continuationToken,
        })
      );
      const objects = (listed.Contents ?? [])
        .map((item) => item.Key)
        .filter((key): key is string => Boolean(key));

      for (let i = 0; i < objects.length; i += 1000) {
        await getS3Client().send(
          new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: {
              Objects: objects.slice(i, i + 1000).map((Key) => ({ Key })),
              Quiet: true,
            },
          })
        );
      }

      continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
    } while (continuationToken);

    await getS3Client().send(new DeleteBucketCommand({ Bucket: bucket }));
  } catch (error) {
    // 桶不存在即无需清理；已删除也视为成功。
    const code = (error as { name?: string }).name;
    if (code !== "NoSuchBucket" && code !== "NotFound") throw error;
  } finally {
    readyBuckets.delete(bucket);
  }
}
