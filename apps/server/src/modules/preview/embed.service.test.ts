import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.PREVIEW_LINK_SECRET = "embed-test-secret";

const { createEmbedToken, verifyEmbedToken } = await import("./embed.service.js");

describe("embed token", () => {
  it("issues a stable token that does not expire", () => {
    const first = createEmbedToken("file-1", "user-1");
    const again = createEmbedToken("file-1", "user-1");
    assert.equal(first.token, again.token);
    assert.equal("expiresAt" in first, false);
    assert.deepEqual(verifyEmbedToken(first.token), { fileId: "file-1", ownerId: "user-1" });
    assert.equal(verifyEmbedToken(`${first.token}x`), null);
  });
});
