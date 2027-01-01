import { describe, expect, it } from "vitest";
import { setupSteps } from "./setupSteps.js";

const ids = (state) => setupSteps({ helperEmail: "team@example.com", ...state }).map((s) => s.id);
const wedding = { wedding_date: "2027-06-01" };

describe("setupSteps", () => {
  it("is empty while loading and once everything is in place", () => {
    expect(ids({ wedding: undefined, loadError: null, helperExists: null })).toEqual([]);
    expect(ids({ wedding, loadError: null, helperExists: true })).toEqual([]);
  });

  it("tells missing tables from a project it can't reach", () => {
    expect(ids({ wedding: undefined, loadError: { code: "PGRST202" } })).toEqual(["database"]);
    expect(ids({ wedding: undefined, loadError: { code: "42P01" } })).toEqual(["database"]);
    expect(ids({ wedding: undefined, loadError: new TypeError("Failed to fetch") })).toEqual(["connection"]);
  });

  it("lists the bridal team account and the wedding date", () => {
    expect(ids({ wedding: null, helperExists: false })).toEqual(["helper", "details"]);
    expect(ids({ wedding: { wedding_date: null }, helperExists: true })).toEqual(["details"]);
  });

  it("doesn't guess about the account, or complain when a later refresh fails", () => {
    expect(ids({ wedding, helperExists: null })).toEqual([]);
    expect(ids({ wedding, loadError: new TypeError("Failed to fetch"), helperExists: true })).toEqual([]);
  });
});
