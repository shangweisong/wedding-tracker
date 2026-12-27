import { describe, it, expect } from "vitest";
import { isChunkLoadError } from "./chunkError.js";

describe("isChunkLoadError", () => {
  it("detects Vite dynamic import failures", () => {
    expect(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: https://app.test/assets/AdminApp-abc.js"))).toBe(true);
    expect(isChunkLoadError(new Error("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError(new Error("Unable to preload CSS for /assets/foo.css"))).toBe(true);
  });

  it("detects ChunkLoadError names", () => {
    const err = new Error("Loading chunk 42 failed");
    err.name = "ChunkLoadError";
    expect(isChunkLoadError(err)).toBe(true);
  });

  it("returns false for normal application errors or nullish values", () => {
    expect(isChunkLoadError(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });
});
