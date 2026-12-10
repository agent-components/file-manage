import { describe, expect, it } from "vitest";
import { uploadContentPath } from "./upload";

describe("uploadContentPath", () => {
  it("puts the directory, filename and mime in the query", () => {
    const url = new URL(uploadContentPath({
      path: "docs",
      filename: "季度 汇报.txt",
      contentType: "text/plain",
    }), "http://localhost");
    expect(url.pathname).toBe("/api/files/content");
    expect(url.searchParams.get("path")).toBe("docs");
    expect(url.searchParams.get("filename")).toBe("季度 汇报.txt");
    expect(url.searchParams.get("contentType")).toBe("text/plain");
  });

  it("omits the root directory and an empty mime", () => {
    const url = new URL(uploadContentPath({ path: "", filename: "a.bin" }), "http://localhost");
    expect(url.searchParams.get("path")).toBeNull();
    expect(url.searchParams.get("contentType")).toBeNull();
    expect(url.searchParams.get("filename")).toBe("a.bin");
  });
});
