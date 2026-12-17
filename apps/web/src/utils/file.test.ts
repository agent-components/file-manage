import { describe, expect, it } from "vitest";
import {
  basename,
  fileExtension,
  formatFileSize,
  getPreviewKind,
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

  it("detects preview kinds", () => {
    expect(getPreviewKind("a.md")).toBe("markdown");
    expect(getPreviewKind("a.PNG")).toBe("image");
    expect(getPreviewKind("doc.pdf")).toBe("pdf");
    expect(getPreviewKind("page.html")).toBe("html");
    expect(getPreviewKind("page.HTM")).toBe("html");
    expect(getPreviewKind("x.bin", "text/html")).toBe("html");
    expect(getPreviewKind("notes.txt")).toBe("text");
    expect(getPreviewKind("run.sh")).toBe("text");
    expect(getPreviewKind("app.js")).toBe("text");
    expect(getPreviewKind("index.php")).toBe("text");
    expect(getPreviewKind("book.xlsx")).toBe("spreadsheet");
    expect(getPreviewKind("old.xls")).toBe("spreadsheet");
    expect(getPreviewKind("report.docx")).toBe("docx");
    expect(getPreviewKind("legacy.doc")).toBe("docx");
    expect(getPreviewKind("clip.mp4")).toBe("video");
    expect(getPreviewKind("clip.WEBM")).toBe("video");
    expect(getPreviewKind("clip.mov")).toBe("video");
    expect(getPreviewKind("x.bin", "video/mp4")).toBe("video");
    expect(getPreviewKind("movie.mkv")).toBeNull();
    expect(getPreviewKind("movie.avi")).toBeNull();
    expect(
      getPreviewKind(
        "x.bin",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      )
    ).toBe("docx");
    expect(getPreviewKind("a.zip")).toBeNull();
  });
});
