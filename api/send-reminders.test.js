import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const state = vi.hoisted(() => ({ sent: [], updates: [], tables: {}, failing: null, failEmailFor: null }));

vi.mock("./_lib/supabaseAdmin.js", () => ({
  supabaseAdmin: () => ({
    from: (table) => {
      const filters = {};
      let updatePayload = null;
      const q = {};
      for (const m of ["select", "neq", "limit"]) q[m] = () => q;
      q.update = (patch) => { updatePayload = patch; return q; };
      q.eq = (k, v) => { filters[k] = v; return q; };
      q.in = (k, v) => { filters[k] = v; return q; };
      const result = () => {
        if (updatePayload) {
          state.updates.push({ table, patch: updatePayload, filters: { ...filters } });
          return { data: null, error: null };
        }
        if (state.failing === table) return { data: null, error: { message: "down" } };
        const rows = state.tables[table];
        if (table === "guest_event_rsvps" && filters.guest_id !== undefined) {
          const ids = Array.isArray(filters.guest_id) ? filters.guest_id : [filters.guest_id];
          return { data: rows.filter((r) => ids.includes(r.guest_id)), error: null };
        }
        return { data: rows, error: null };
      };
      q.maybeSingle = async () => result();
      q.then = (ok, fail) => Promise.resolve(result()).then(ok, fail);
      return q;
    },
  }),
}));
vi.mock("./_lib/emailProvider.js", () => ({
  sendEmail: async (m) => {
    if (state.failEmailFor && m.to === state.failEmailFor) throw new Error("smtp down");
    state.sent.push(m);
  },
  getFromAddress: () => "couple@example.com",
  missingEmailEnvVars: () => [],
}));

import handler from "./send-reminders.js";

const guest = (id, relationship_group, extra = {}) => ({
  id, name: id, email: `${id}@example.com`, rsvp_status: "confirmed", relationship_group, last_reminder_sent_at: "2027-09-13", ...extra,
});

// Runs the reminder job; returns each guest's schedule labels.
async function remind(overrideDays = "30") {
  let body;
  const res = { status: () => res, json: (b) => { body = b; return res; }, end: () => res };
  await handler({ headers: { authorization: "Bearer s" }, query: { override_days: String(overrideDays) } }, res);
  const labels = Object.fromEntries(state.sent.map((m) => [
    m.to.split("@")[0], ["Tea Ceremony", "Solemnisation", "Meal"].filter((l) => m.html.includes(`>${l}</td>`)),
  ]));
  return Object.assign(labels, { _body: body });
}

describe("30-day reminder email", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "s");
    state.sent = [];
    state.updates = [];
    state.failing = null;
    state.failEmailFor = null;
    state.tables = {
      weddings: {
        bride_name: "Mei", groom_name: "Wei", wedding_date: "2027-12-12", venue_name: "Hall", enable_smart_rsvp: true,
        tea_ceremony_time: "09:00:00", ceremony_time: "11:00:00", dinner_time: "12:00:00",
      },
      guests: [guest("family", "family"), guest("colleague", "colleagues"), guest("skipsRom", "family")],
      wedding_events: [
        { id: "tea", start_time: "09:00:00", is_active: true, audience_groups: ["family"] },
        { id: "rom", start_time: "11:00:00", is_active: true, audience_groups: ["family"] },
        { id: "lunch", start_time: "12:00:00", is_active: true, audience_groups: [] },
      ],
      guest_event_rsvps: [["tea", "confirmed"], ["rom", "declined"], ["lunch", "confirmed"]]
        .map(([event_id, status]) => ({ guest_id: "skipsRom", event_id, status, invited: true })),
    };
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it("lists only the events each guest is going to", async () => {
    const out = await remind();
    expect({ family: out.family, colleague: out.colleague, skipsRom: out.skipsRom }).toEqual({
      family: ["Tea Ceremony", "Solemnisation", "Meal"],
      colleague: ["Meal"],
      skipsRom: ["Tea Ceremony", "Meal"],
    });
  });

  it("calls the meal a meal, since it may not be a dinner", async () => {
    await remind();
    expect(state.sent[0].subject).toContain("One month to go");
    expect(state.sent[0].html).not.toContain("Dinner");
  });

  it("lists every time that is set when per-event RSVP is off", async () => {
    Object.assign(state.tables.weddings, { enable_smart_rsvp: false, ceremony_time: null });
    expect((await remind()).colleague).toEqual(["Tea Ceremony", "Meal"]);
  });

  it("still sends the full schedule if the events can't be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    state.failing = "wedding_events";
    expect((await remind()).colleague).toEqual(["Tea Ceremony", "Solemnisation", "Meal"]);
  });

  it("does not send guest reminders on or after the wedding date", async () => {
    state.tables.guests = [guest("late", "friends", { last_reminder_sent_at: null })];
    const onDay = await remind(0);
    expect(state.sent).toHaveLength(0);
    expect(onDay._body.sent).toBe(0);

    const after = await remind(-5);
    expect(state.sent).toHaveLength(0);
    expect(after._body.sent).toBe(0);
  });

  it("sends the 30-day logistics email (not 90-day) for a late RSVP within 30 days", async () => {
    state.tables.guests = [guest("late", "colleagues", { last_reminder_sent_at: null, second_reminder_sent_at: null })];
    await remind(20);
    expect(state.sent).toHaveLength(1);
    expect(state.sent[0].subject).toContain("One month to go");
    expect(state.sent[0].subject).not.toContain("90 days");
    const stamp = state.updates.find((u) => u.table === "guests");
    expect(stamp?.patch).toMatchObject({
      last_reminder_sent_at: expect.any(String),
      second_reminder_sent_at: expect.any(String),
    });
  });

  it("records reminder timestamps per guest so a mid-batch email failure does not cause duplicates", async () => {
    state.failEmailFor = "colleague@example.com";
    const out = await remind(30);
    // family succeeded before colleague failed, so family must already be stamped in DB.
    expect(state.sent.map((m) => m.to)).toEqual(["family@example.com"]);
    expect(state.updates.some((u) => u.table === "guests" && (u.filters.id === "family" || u.filters.id?.includes?.("family")))).toBe(true);
    expect(out._body.guestError).toContain("smtp down");
  });
});
