import { describe, it, expect } from "vitest";
import { HELPER_HOME, HOME, helperView, parseViewHash, viewHash } from "./adminView.js";

describe("admin tab in the address", () => {
  it("round-trips, and leaves the home tab out", () => {
    const at = { mode: "dday", view: "tables" };
    expect(viewHash(at)).toBe("#dday/tables");
    expect(parseViewHash(viewHash(at))).toEqual(at);
    expect(viewHash(HOME)).toBe("");
    expect(parseViewHash("")).toEqual(HOME);
  });

  it("falls back to home for unknown, mismatched or turned-off tabs", () => {
    for (const hash of ["#pay", "#dday/budget", "#planning", "#constructor/name"]) expect(parseViewHash(hash)).toEqual(HOME);
    expect(parseViewHash("#dday/submissions", ["submissions"])).toEqual(HOME);
  });

  it("keeps helpers to their own tabs", () => {
    expect(helperView({ mode: "dday", view: "tables" })).toEqual({ mode: "dday", view: "tables" });
    expect(helperView({ mode: "planning", view: "budget" })).toEqual(HELPER_HOME);
    expect(helperView({ mode: "dday", view: "submissions" })).toEqual(HELPER_HOME);
  });
});
