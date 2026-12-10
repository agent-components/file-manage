import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FileError } from "../../shared/errors.js";
import { readContentLength } from "../../http/openapi/content.routes.js";
import { resolveUploadTarget } from "./file.service.js";
import {
  createGetTransferToken,
  createPutTransferToken,
  readGetTransferToken,
  readPutTransferToken,
  transferContentUrl,
} from "./transfer-token.js";

describe("transfer token", () => {
  it("round-trips a put token and rejects it as a download", () => {
    const { token, expiresAt } = createPutTransferToken({
      ownerId: "user-1",
      parentPath: "docs",
      filename: "a/b.txt",
      contentType: "text/plain",
    });
    assert.ok(expiresAt.getTime() > Date.now());
    assert.deepEqual(readPutTransferToken(token), {
      ownerId: "user-1",
      parentPath: "docs",
      filename: "a/b.txt",
      contentType: "text/plain",
      exp: expiresAt.getTime(),
    });
    assert.equal(readGetTransferToken(token), null);
    assert.equal(readPutTransferToken(`${token}x`), null);
  });

  it("round-trips a get token and rejects an expired one", () => {
    const { token } = createGetTransferToken({ ownerId: "user-1", fileId: "file-1" }, -1);
    assert.equal(readGetTransferToken(token), null);
    const fresh = createGetTransferToken({ ownerId: "user-1", fileId: "file-1" });
    assert.equal(readGetTransferToken(fresh.token)?.fileId, "file-1");
    assert.equal(readPutTransferToken(fresh.token), null);
  });

  it("puts the token on the streaming URL", () => {
    const { token } = createPutTransferToken({
      ownerId: "user-1",
      parentPath: "",
      filename: "a.txt",
    });
    const url = new URL(transferContentUrl("https://files.example", token));
    assert.equal(url.origin, "https://files.example");
    assert.equal(url.pathname, "/api/files/content");
    assert.equal(url.searchParams.get("token"), token);
  });
});

describe("resolveUploadTarget", () => {
  it("keeps a nested filename under the parent directory", () => {
    const target = resolveUploadTarget("docs", "a/b.txt");
    assert.equal(target.path, "docs/a/b.txt");
    assert.equal(target.cleanName, "b.txt");
    assert.equal(target.needsFolders, true);
    assert.equal(target.contentType, "text/plain");
  });

  it("rejects parent traversal in the filename", () => {
    assert.throws(() => resolveUploadTarget("docs", "../secret.txt"), FileError);
  });
});

describe("readContentLength", () => {
  it("requires a safe integer", () => {
    assert.equal(readContentLength("0"), 0);
    assert.equal(readContentLength("1024"), 1024);
    assert.throws(() => readContentLength(undefined), (error: unknown) => {
      return error instanceof FileError && error.status === 411;
    });
    assert.throws(() => readContentLength("-1"), FileError);
  });
});
