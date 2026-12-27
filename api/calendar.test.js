import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({ wedding: null, events: [], failing: null }));

vi.mock("./_lib/supabaseAdmin.js", () => ({
  supabaseAdmin: () => ({
    from: (table) => {
      const q = {};
      for (const m of ["select", "eq", "limit"]) q[m] = () => q;
      const result = () => (state.failing === table
        ? { data: null, error: { message: "down" } }
        : { data: table === "weddings" ? state.wedding : state.events, error: null });
      q.maybeSingle = async () => result();
      q.then = (ok, fail) => Promise.resolve(result()).then(ok, fail);
      return q;
    },
  }),
}));

import handler from "./calendar.js";

async function get(query = {}, method = "GET") {
  const out = { headers: {} };
  const res = {
    setHeader: (k, v) => { out.headers[k] = v; return res; },
    status: (code) => { out.code = code; return res; },
    send: (body) => { out.body = body; return res; },
    end: () => res,
  };
  await handler({ method, query }, res);
  return out;
}

describe("calendar file", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    state.failing = null;
    state.events = [{ id: "rom", start_time: "11:00:00" }, { id: "lunch", start_time: "12:00:00" }];
    state.wedding = {
      id: "w", bride_name: "Mei", groom_name: "Wei", wedding_date: "2027-12-12", venue_name: "Hall",
      ceremony_time: "11:00:00", dinner_time: "12:00:00", wedding_timezone: "Asia/Singapore", enable_smart_rsvp: true,
    };
  });

  it("is served as a calendar to open, not an attachment to save", async () => {
    const { code, headers, body } = await get();
    expect(code).toBe(200);
    expect(headers["Content-Type"]).toBe("text/calendar; charset=utf-8");
    expect(headers["Content-Disposition"]).toMatch(/^inline/);
    expect(body).toContain("DTSTART:20271212T030000Z");
  });

  it("starts at the events in the link", async () => {
    expect((await get({ events: "lunch" })).body).toContain("DTSTART:20271212T040000Z");
    expect((await get({ events: "rom,lunch" })).body).toContain("DTSTART:20271212T030000Z");
    expect((await get({ events: ["lunch"] })).body).toContain("DTSTART:20271212T040000Z");
  });

  it("gives the full day when the events are unknown or can't be read", async () => {
    expect((await get({ events: "gone" })).body).toContain("DTSTART:20271212T030000Z");
    state.failing = "wedding_events";
    expect((await get({ events: "lunch" })).body).toContain("DTSTART:20271212T030000Z");
  });

  it("fails cleanly", async () => {
    expect((await get({}, "POST")).code).toBe(405);
    state.wedding = { ...state.wedding, wedding_date: null };
    expect((await get()).code).toBe(404);
    state.failing = "weddings";
    expect((await get()).code).toBe(500);
  });
});
