import { describe, expect, it } from "vitest";
import {
  basename,
  fileExtension,
  formatFileSize,
  guessContentType,
  isPathInside,
  joinPath,
  normalizePath,
  parentPath,
} from "@file-manage/shared";

describe("path utils", () => {
  it("normalizes slashes", () => {
    expect(normalizePath("/docs//readme/")).toBe("docs/readme");
    expect(normalizePath("")).toBe("");
  });

  it("joins parent and name", () => {
    expect(joinPath("docs", "a.md")).toBe("docs/a.md");
    expect(joinPath("", "a.md")).toBe("a.md");
    expect(joinPath(null, "a.md")).toBe("a.md");
  });

  it("extracts parent and base name", () => {
    expect(parentPath("docs/sub/a.md")).toBe("docs/sub");
    expect(parentPath("a.md")).toBe("");
    expect(basename("docs/sub/a.md")).toBe("a.md");
    expect(basename("a.md")).toBe("a.md");
  });

  it("checks path prefix", () => {
    expect(isPathInside("docs/a.md", "docs")).toBe(true);
    expect(isPathInside("docs/sub/a.md", "docs")).toBe(true);
    expect(isPathInside("docsy/a.md", "docs")).toBe(false);
    expect(isPathInside("anything", "")).toBe(true);
  });
});

describe("mime utils", () => {
  it("reads extension", () => {
    expect(fileExtension("a.MD")).toBe("md");
    expect(fileExtension("noext")).toBe("");
    expect(fileExtension(".gitignore")).toBe("");
  });

  it("guesses content type", () => {
    expect(guessContentType("a.md")).toBe("text/markdown");
    expect(guessContentType("a.png")).toBe("image/png");
    expect(guessContentType("a.unknown")).toBe("application/octet-stream");
  });

  it("formats size", () => {
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(1024)).toBe("1.0 KB");
    expect(formatFileSize(1024 * 1024 * 5)).toBe("5.0 MB");
  });
});
