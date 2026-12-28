import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const state = vi.hoisted(() => ({ wedding: null, sent: [], guest: {}, events: [], rsvps: [], eventError: null }));

vi.mock("./_lib/supabaseAdmin.js", () => ({
  supabaseAdmin: () => ({
    from: (table) => {
      const guest = { id: "g1", name: "ann lee", email: "ann@example.com", rsvp_status: "confirmed", rsvp_token: "t", ...state.guest };
      const rows = { wedding_events: state.events, guest_event_rsvps: state.rsvps }[table];
      const q = { select: () => q, eq: () => q, limit: () => q };
      q.single = async () => ({ data: guest, error: null });
      q.maybeSingle = async () => ({ data: table === "weddings" ? state.wedding : null, error: null });
      q.then = (ok, fail) => Promise.resolve({ data: state.eventError ? null : rows, error: state.eventError }).then(ok, fail);
      return q;
    },
  }),
}));
vi.mock("./_lib/emailProvider.js", () => ({
  sendEmail: async (m) => { state.sent.push(m); },
  getFromAddress: () => "couple@example.com",
  missingEmailEnvVars: () => [],
}));

import handler from "./send-rsvp-email.js";
import { buildIcsDataUrl } from "../src/rsvp/buildIcs.js";

const WEDDING = {
  id: "w1", bride_name: "Mei", groom_name: "Wei", wedding_date: "2027-12-12",
  ceremony_time: "11:00:00", dinner_time: "12:00:00", wedding_timezone: "Asia/Singapore",
  venue_name: "Grand Hall", venue_address: "1 Road\nSingapore",
};

async function confirm(wedding) {
  state.wedding = wedding;
  const res = { status(c) { res.code = c; return res; }, json() { return res; }, end() { return res; } };
  await handler({ method: "POST", headers: { "x-webhook-secret": "s" }, body: { guest_id: "g1" } }, res);
  const [mail] = state.sent;
  return { code: res.code, html: mail?.html, ics: mail && Buffer.from(mail.attachments[0].content, "base64").toString() };
}

describe("confirmation email", () => {
  beforeEach(() => {
    Object.assign(state, { sent: [], guest: {}, events: [], rsvps: [], eventError: null });
    vi.stubEnv("RSVP_WEBHOOK_SECRET", "s"); });
  afterEach(() => vi.unstubAllEnvs());

  it("attaches the same event as the Add to Calendar button", async () => {
    const { code, html, ics } = await confirm(WEDDING);
    const stamp = (s) => s.replace(/DTSTAMP:.*/, "");
    expect(code).toBe(200);
    expect(html).toContain("Ceremony: 11:00&nbsp;&nbsp;·&nbsp;&nbsp;Meal: 12:00");
    expect(stamp(ics)).toBe(stamp(decodeURIComponent(buildIcsDataUrl(WEDDING).split(",")[1])));
  });

  it("still sends when the meal time or both times aren't set", async () => {
    const one = await confirm({ ...WEDDING, dinner_time: null });
    expect(one.html).toContain("Ceremony: 11:00");
    expect(one.html).not.toContain("Meal:");
    state.sent = [];
    const none = await confirm({ ...WEDDING, dinner_time: null, ceremony_time: null });
    expect(none.html).not.toContain("Ceremony:");
    expect(none.ics).toContain("DTSTART;VALUE=DATE:20271212");
  });

  describe("with per-event RSVPs", () => {
    const smart = { ...WEDDING, enable_smart_rsvp: true };
    const start = async (w = smart) => (await confirm(w)).ics.match(/DTSTART:(\S+)/)[1];
    beforeEach(() => {
      state.events = [
        { id: "rom", start_time: "11:00:00", is_active: true, audience_groups: ["family"] },
        { id: "lunch", start_time: "12:00:00", is_active: true, audience_groups: [] },
      ];
    });
    const answer = (event_id, status) => ({ guest_id: "g1", event_id, status, invited: true });

    it("starts at the lunch for a guest who isn't asked to the ROM", async () => {
      state.guest = { relationship_group: "colleagues" };
      expect(await start()).toBe("20271212T040000Z");
    });

    it("starts at the ROM for a guest going to it", async () => {
      state.guest = { relationship_group: "family" };
      expect(await start()).toBe("20271212T030000Z");
    });

    it("lists only the times of events the guest is going to", async () => {
      state.guest = { relationship_group: "colleagues" };
      const lunchOnly = (await confirm(smart)).html;
      expect(lunchOnly).toContain("Meal: 12:00");
      expect(lunchOnly).not.toContain("Ceremony:");
      state.sent = [];
      state.guest = { relationship_group: "family" };
      expect((await confirm(smart)).html).toContain("Ceremony: 11:00&nbsp;&nbsp;·&nbsp;&nbsp;Meal: 12:00");
    });

    it("gives a guest going only to the tea ceremony its time", async () => {
      state.events.push({ id: "tea", start_time: "09:00:00", is_active: true, audience_groups: ["family"] });
      state.guest = { relationship_group: "family" };
      state.rsvps = [answer("tea", "confirmed"), answer("rom", "declined"), answer("lunch", "declined")];
      const { html, ics } = await confirm({ ...smart, tea_ceremony_time: "09:00:00" });
      expect(html).toContain("Tea Ceremony: 09:00");
      expect(ics).toContain("DTSTART:20271212T010000Z");
    });

    it("follows the guest's own answers", async () => {
      state.guest = { relationship_group: "family" };
      state.rsvps = [answer("rom", "declined"), answer("lunch", "confirmed")];
      expect(await start()).toBe("20271212T040000Z");
    });

    it("uses the full day when per-event RSVP is off or the events can't be read", async () => {
      state.guest = { relationship_group: "colleagues" };
      expect(await start(WEDDING)).toBe("20271212T030000Z");
      state.sent = [];
      state.eventError = { message: "down" };
      vi.spyOn(console, "error").mockImplementation(() => {});
      expect(await start()).toBe("20271212T030000Z");
      vi.restoreAllMocks();
    });
  });
});
