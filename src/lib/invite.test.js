import { describe, it, expect } from "vitest";
import {
  buildWeddingSiteLink, sheetLeadCode, formatInviteDate, inviteContent, inviteProblems, fitFontSize, wrapText,
} from "./invite.js";

const ORIGIN = "https://example.com";
const wedding = {
  bride_name: "Siew Yong", groom_name: "Wei Ming", name_order: "groom_first",
  wedding_date: "2026-12-12", venue_name: " The Grand Ballroom ", venue_address: "123 Wedding Ave",
  ceremony_time: "14:00", slug: "us", is_published: true,
};
const measure = (text, size = 1) => text.length * size;

describe("buildWeddingSiteLink", () => {
  it("builds the wedding page URL and encodes the slug", () => {
    expect(buildWeddingSiteLink(ORIGIN, "a b")).toBe("https://example.com/wedding/a%20b");
  });
  it("returns an empty string without a slug", () => {
    expect(buildWeddingSiteLink(ORIGIN, "  ")).toBe("");
    expect(buildWeddingSiteLink(ORIGIN, null)).toBe("");
  });
});

describe("sheetLeadCode", () => {
  it("opens the wedding site when the page has a URL", () => {
    expect(sheetLeadCode(ORIGIN, wedding)).toEqual({ label: "Wedding Site", url: "https://example.com/wedding/us" });
  });
  it("falls back to an accurately labelled RSVP form link", () => {
    expect(sheetLeadCode(ORIGIN, null)).toEqual({ label: "RSVP here", url: "https://example.com/rsvp" });
  });
});

describe("formatInviteDate", () => {
  it("keeps the calendar day in any timezone", () => {
    expect(formatInviteDate("2026-12-12")).toBe("Saturday, 12 December 2026");
  });
  it("is blank for missing or malformed dates", () => {
    expect(formatInviteDate("")).toBe("");
    expect(formatInviteDate(undefined)).toBe("");
    expect(formatInviteDate("soon")).toBe("");
    expect(formatInviteDate("2026-02-31")).toBe("");
  });
});

describe("inviteContent", () => {
  it("gives a general invite only the wedding site code", () => {
    const c = inviteContent({ wedding, guest: null, origin: ORIGIN });
    expect(c.names).toEqual(["Wei Ming", "Siew Yong"]);
    expect(c.greeting).toBe("Dear family and friends,");
    expect(c.venue).toBe("The Grand Ballroom");
    expect(c.codes).toEqual([{ label: "Wedding Site", url: "https://example.com/wedding/us" }]);
  });
  it("adds the guest's own RSVP code to a specialized invite", () => {
    const c = inviteContent({ wedding, guest: { name: "Aunt Mei", rsvp_token: "tok" }, origin: ORIGIN });
    expect(c.greeting).toBe("Dear Aunt Mei,");
    expect(c.codes).toEqual([
      { label: "Wedding Site", url: "https://example.com/wedding/us" },
      { label: "RSVP here", url: "https://example.com/rsvp?token=tok" },
    ]);
  });
  it("never presents the generic RSVP link as a personal one", () => {
    const c = inviteContent({ wedding, guest: { name: "Aunt Mei" }, origin: ORIGIN });
    expect(c.codes.map((x) => x.label)).toEqual(["Wedding Site"]);
  });
  it("does not leak event times", () => {
    expect(JSON.stringify(inviteContent({ wedding, guest: null, origin: ORIGIN }))).not.toContain("14:00");
  });
});

describe("invite PINs", () => {
  const pinned = {
    ...wedding, enable_open_rsvp: true, rsvp_pin: " LOVE26 ", enable_photowall: true, photowall_pin: "SNAP",
  };
  const pins = (w, opts) => inviteContent({ wedding: w, guest: null, origin: ORIGIN, ...opts }).pins;

  it("includes both PINs on general and specialized invites", () => {
    const both = [{ label: "RSVP PIN", value: "LOVE26" }, { label: "Photowall PIN", value: "SNAP" }];
    expect(pins(pinned)).toEqual(both);
    expect(pins(pinned, { guest: { name: "Aunt Mei", rsvp_token: "tok" } })).toEqual(both);
  });
  it("leaves out the PIN of a feature that is off", () => {
    expect(pins({ ...pinned, enable_open_rsvp: false }).map((p) => p.label)).toEqual(["Photowall PIN"]);
    expect(pins({ ...pinned, enable_photowall: false }).map((p) => p.label)).toEqual(["RSVP PIN"]);
    expect(pins(pinned, { photowallAvailable: false }).map((p) => p.label)).toEqual(["RSVP PIN"]);
    expect(pins(wedding)).toEqual([]);
  });
  it("warns when a feature is on but its PIN can't be read", () => {
    const missing = { ...pinned, rsvp_pin: undefined, photowall_pin: "" };
    expect(pins(missing)).toEqual([]);
    expect(inviteProblems(missing).warnings).toHaveLength(2);
    expect(inviteProblems(missing, { photowallAvailable: false }).warnings).toHaveLength(1);
    expect(inviteProblems(pinned).warnings).toEqual([]);
  });
});

describe("inviteProblems", () => {
  it("passes a complete wedding", () => {
    expect(inviteProblems(wedding)).toEqual({ blocking: [], warnings: [] });
  });
  it("blocks without names or a page URL", () => {
    expect(inviteProblems(null).blocking).toHaveLength(2);
    expect(inviteProblems({ ...wedding, slug: "" }).blocking).toHaveLength(1);
    expect(inviteProblems({ ...wedding, groom_name: "" }).blocking).toHaveLength(1);
  });
  it("warns about an unpublished page and missing details", () => {
    const { blocking, warnings } = inviteProblems({ ...wedding, is_published: false, wedding_date: null, venue_name: "" });
    expect(blocking).toEqual([]);
    expect(warnings).toHaveLength(3);
  });
});

describe("text fitting", () => {
  it("shrinks only as far as needed, and stops at the minimum", () => {
    expect(fitFontSize("abcde", { max: 10, min: 4, width: 100, measure })).toBe(10);
    expect(fitFontSize("abcde", { max: 10, min: 4, width: 30, measure })).toBe(6);
    expect(fitFontSize("abcde", { max: 10, min: 4, width: 5, measure })).toBe(4);
  });
  it("wraps on words", () => {
    expect(wrapText("one two three", { width: 7, maxLines: 3, measure })).toEqual(["one two", "three"]);
  });
  it("breaks text that has no spaces", () => {
    expect(wrapText("新加坡大酒店", { width: 4, maxLines: 3, measure })).toEqual(["新加坡大", "酒店"]);
  });
  it("marks text cut at the line limit", () => {
    expect(wrapText("one two three four", { width: 7, maxLines: 1, measure })).toEqual(["one tw…"]);
  });
  it("returns no lines for blank text", () => {
    expect(wrapText("", { width: 7, maxLines: 2, measure })).toEqual([]);
  });
});
