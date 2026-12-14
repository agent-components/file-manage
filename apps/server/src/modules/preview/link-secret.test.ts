import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "production";
delete process.env.PREVIEW_LINK_SECRET;

const { createEmbedToken, verifyEmbedToken } = await import("./embed.service.js");
const { createPutTransferToken, readPutTransferToken } = await import("../files/transfer-token.js");

describe("link signing without PREVIEW_LINK_SECRET", () => {
  it("still issues preview and transfer tokens in production", () => {
    const preview = createEmbedToken("file-1", "user-1");
    assert.deepEqual(verifyEmbedToken(preview.token), { fileId: "file-1", ownerId: "user-1" });

    const transfer = createPutTransferToken({
      ownerId: "user-1",
      parentPath: "docs",
      filename: "a.txt",
    });
    assert.equal(readPutTransferToken(transfer.token)?.filename, "a.txt");
  });
});
