import { describe, it, expect } from "vitest";
import { shouldRedirectToPay } from "./payRoute.js";

describe("shouldRedirectToPay", () => {
  it("matches #pay and #/pay when angbao is enabled", () => {
    expect(shouldRedirectToPay("#pay", true)).toBe(true);
    expect(shouldRedirectToPay("#/pay", true)).toBe(true);
  });

  it("returns false when angbao is disabled", () => {
    expect(shouldRedirectToPay("#pay", false)).toBe(false);
    expect(shouldRedirectToPay("#/pay", false)).toBe(false);
  });

  it("returns false for empty or unrelated hashes", () => {
    expect(shouldRedirectToPay("", true)).toBe(false);
    expect(shouldRedirectToPay("#rsvp", true)).toBe(false);
    expect(shouldRedirectToPay(null, true)).toBe(false);
  });
});
