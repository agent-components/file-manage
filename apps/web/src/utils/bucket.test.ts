import { describe, expect, it } from "vitest";
import { bucketNameForUser, hashUserId, slugifyBucketPart } from "@file-manage/shared";

describe("bucket naming", () => {
  it("slugifies to S3-legal bucket name parts", () => {
    expect(slugifyBucketPart("User Name")).toBe("user-name");
    expect(slugifyBucketPart("张三")).toBe("");
    expect(slugifyBucketPart("--lead")).toBe("lead");
    expect(slugifyBucketPart("a..b")).toBe("a.b");
    expect(slugifyBucketPart("UPPER_case")).toBe("upper-case");
  });

  it("derives a deterministic bucket name", () => {
    const a = bucketNameForUser("user-123", "file-manage");
    const b = bucketNameForUser("user-123", "file-manage");
    expect(a).toBe(b);
    expect(a.startsWith("file-manage-")).toBe(true);
  });

  it("gives different users different buckets even when slugs collide", () => {
    // 这两个 id slug 化后完全相同，但桶名必须不同
    const a = bucketNameForUser("user-abc", "p");
    const b = bucketNameForUser("user_abc", "p");
    expect(a).not.toBe(b);
  });

  it("keeps bucket names within S3 limits", () => {
    const long = "x".repeat(200);
    const name = bucketNameForUser(long, "file-manage");
    expect(name.length).toBeLessThanOrEqual(63);
    expect(name).toMatch(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/);
  });

  it("produces a legal name for ids with no slug characters", () => {
    const name = bucketNameForUser("张三", "file-manage");
    expect(name).toMatch(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/);
    expect(name.length).toBeLessThanOrEqual(63);
  });

  it("handles a very long prefix", () => {
    const name = bucketNameForUser("u1", "p".repeat(100));
    expect(name.length).toBeLessThanOrEqual(63);
  });

  it("hashes stably and with enough width", () => {
    expect(hashUserId("abc")).toBe(hashUserId("abc"));
    expect(hashUserId("abc")).not.toBe(hashUserId("abd"));
    expect(hashUserId("abc").length).toBe(16);
  });
});
