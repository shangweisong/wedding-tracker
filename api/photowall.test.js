import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({
  staleRows: [],
  deletedObjects: [],
  deletedOriginals: [],
  deletedRowIds: [],
}));

vi.mock("./_lib/supabaseAdmin.js", () => ({
  supabaseAdmin: () => ({
    from: (table) => {
      let mode = "select";
      const q = {};
      q.select = () => { mode = "select"; return q; };
      q.delete = () => { mode = "delete"; return q; };
      q.eq = (k, v) => {
        if (mode === "delete" && table === "photowall_photos" && k === "id") {
          state.deletedRowIds.push(v);
        }
        return q;
      };
      q.lt = () => q;
      q.limit = () => q;
      q.then = (ok, fail) => Promise.resolve({
        data: mode === "select" ? state.staleRows : null,
        error: null,
      }).then(ok, fail);
      return q;
    },
    rpc: async () => ({ data: { id: "new-id" }, error: null }),
  }),
}));

vi.mock("./_lib/photoStorage/index.js", () => ({
  missingPhotoStorageEnvVars: () => [],
  createUploadGrant: async () => ({ mode: "put", url: "https://example.test/put", headers: {} }),
  headObject: async () => ({ exists: true, size: 100, contentType: "image/jpeg" }),
  publicUrlFor: async () => "https://example.test/photo.jpg",
  deleteObject: async (args) => { state.deletedObjects.push(args); },
  photoOriginalsProvider: () => null,
  missingPhotoOriginalsEnvVars: () => [],
  createOriginalUploadGrant: async () => null,
  deleteOriginalObjects: async (args) => { state.deletedOriginals.push(args); },
}));

import handler from "./photowall.js";

describe("api/photowall pruneStalePending", () => {
  beforeEach(() => {
    state.staleRows = [];
    state.deletedObjects = [];
    state.deletedOriginals = [];
    state.deletedRowIds = [];
  });

  it("deletes archived original objects alongside downscaled objects when pruning stale pending rows", async () => {
    const uuid = "11111111-2222-3333-4444-555555555555";
    state.staleRows = [
      { id: "stale-1", object_key: `photowall/${uuid}.jpg`, public_url: "" },
    ];
    let statusCode = 0;
    const res = {
      status(code) { statusCode = code; return this; },
      json() { return this; },
      end() { return this; },
    };
    await handler({
      method: "POST",
      headers: { "x-real-ip": "203.0.113.10" },
      body: { action: "grant", pin: "1234", contentType: "image/jpeg", sizeBytes: 1024 },
    }, res);

    expect(statusCode).toBe(200);
    expect(state.deletedObjects).toEqual([{ key: `photowall/${uuid}.jpg`, url: "" }]);
    expect(state.deletedOriginals).toEqual([{ uuid }]);
    expect(state.deletedRowIds).toEqual(["stale-1"]);
  });
});
