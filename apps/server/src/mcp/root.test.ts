import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assertInsideRoot, parseMcpRoot, pathWithinRoot, resolveMcpPath } from "./root.js";

describe("mcp root", () => {
  it("空参数表示不限制", () => {
    assert.equal(parseMcpRoot(undefined), "");
    assert.equal(parseMcpRoot(""), "");
    assert.equal(parseMcpRoot(["docs/a"]), "docs/a");
  });

  it("拒绝跳出目录", () => {
    assert.throws(() => parseMcpRoot("../secret"), /文件不存在/);
    assert.throws(() => resolveMcpPath("docs", "../secret"), /文件不存在/);
  });

  it("把相对路径接到操作目录下", () => {
    assert.equal(resolveMcpPath("docs/proj", ""), "docs/proj");
    assert.equal(resolveMcpPath("docs/proj", "notes/a.md"), "docs/proj/notes/a.md");
    assert.equal(resolveMcpPath("", "notes"), "notes");
  });

  it("按操作目录改写展示路径并拦住目录外文件", () => {
    assert.equal(pathWithinRoot("docs/proj/a.md", "docs/proj"), "a.md");
    assert.equal(pathWithinRoot("docs/proj", "docs/proj"), "");
    assert.throws(() => assertInsideRoot("other/a.md", "docs/proj"), /文件不存在/);
    assert.throws(() => assertInsideRoot("docs/proj", "docs/proj"), /文件不存在/);
    assert.doesNotThrow(() => assertInsideRoot("docs/proj/a.md", "docs/proj"));
  });
});
