import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildServer } from "../../server.js";

describe("PUT /api/files/content", () => {
  it("uses the streaming route and rejects an invalid token", async () => {
    const app = await buildServer();
    try {
      const response = await app.inject({
        method: "PUT",
        url: "/api/files/content?token=nope",
        headers: {
          "content-type": "application/octet-stream",
          "content-length": "4",
        },
        payload: Buffer.from("test"),
      });
      assert.equal(response.statusCode, 401);
      assert.equal(response.json().message, "上传链接无效或已过期");

      const download = await app.inject({
        method: "GET",
        url: "/api/files/content?token=nope",
      });
      assert.equal(download.statusCode, 401);
      assert.equal(download.json().message, "下载链接无效或已过期");

      const bearer = await app.inject({
        method: "PUT",
        url: "/api/files/content?filename=a.txt",
        headers: {
          "content-type": "application/octet-stream",
          "content-length": "4",
        },
        payload: Buffer.from("test"),
      });
      assert.equal(bearer.statusCode, 401);
      assert.equal(bearer.json().message, "未登录");

      const removed = await app.inject({
        method: "POST",
        url: "/api/files",
        headers: { "content-type": "application/json" },
        payload: { filename: "a.txt", base64: "YQ==" },
      });
      assert.equal(removed.statusCode, 404);
    } finally {
      await app.close();
    }
  });
});
