import { describe, it, expect } from "vitest";
import { eventAnswers, rsvpFieldLocks, rsvpEditPatch, applyRsvpMirror, eventAnswerWrite } from "./eventEdit.js";

const rom = { id: "rom", name: "ROM", is_active: true };
const lunch = { id: "lunch", name: "Lunch", is_active: true, requires_meal: true };
const hidden = { id: "hidden", name: "Old", is_active: false };
const events = [rom, lunch, hidden];
const row = (guest_id, event_id, extra = {}) => ({ guest_id, event_id, invited: true, status: "pending", ...extra });
const guest = { id: "g1", primary_guest_id: null, rsvp_status: "pending", rsvp_at: null };
const answersFor = (g, rows = [], evs = events, guests = [g]) => eventAnswers(guests, evs, rows, "lunch").get(g.id);
const brief = (rows) => rows.map((r) => `${r.ev.id}:${r.status}`);

describe("eventAnswers", () => {
  it("includes guests with no per-event answers, as pending", () => {
    expect(brief(answersFor(guest))).toEqual(["rom:pending", "lunch:pending"]);
  });

  it("uses the overall RSVP for a guest who only gave a yes or no", () => {
    const yes = { ...guest, rsvp_status: "confirmed", meal_choice: "Normal", dietary_notes: "No nuts" };
    const [r, l] = answersFor(yes);
    expect(r).toMatchObject({ status: "confirmed", meal: "", dietary: "", own: false });
    expect(l).toMatchObject({ status: "confirmed", meal: "Normal", dietary: "No nuts", own: false });
    expect(brief(answersFor({ ...guest, rsvp_status: "declined" }))).toEqual(["rom:declined", "lunch:declined"]);
  });

  it("prefers per-event answers, and never assumes a yes to an event not answered", () => {
    const g = { ...guest, rsvp_status: "confirmed" };
    expect(brief(answersFor(g, [row("g1", "lunch", { status: "confirmed" })]))).toEqual(["rom:pending", "lunch:confirmed"]);
  });

  it("ignores rows left over from an old un-invite", () => {
    const g = { ...guest, rsvp_status: "confirmed" };
    expect(brief(answersFor(g, [row("g1", "rom", { invited: false, status: "declined" })]))).toEqual(["rom:confirmed", "lunch:confirmed"]);
  });

  it("follows Show to, using the main guest's relationship for a plus-one", () => {
    const evs = [{ ...rom, audience_groups: ["family"] }, lunch];
    const colleague = { ...guest, relationship_group: "colleagues" };
    expect(brief(answersFor(colleague, [], evs))).toEqual(["lunch:pending"]);
    const family = { ...guest, relationship_group: "family" };
    const child = { id: "c1", primary_guest_id: "g1", rsvp_status: "pending" };
    expect(brief(answersFor(child, [], evs, [family, child]))).toEqual(["rom:pending", "lunch:pending"]);
  });

  it("still lists saved answers for events no longer shown, marked as not asked unless coming", () => {
    const evs = [{ ...rom, audience_groups: ["family"] }, lunch, hidden];
    const rows = [row("g1", "rom", { status: "declined" }), row("g1", "lunch"), row("g1", "hidden")];
    expect(answersFor(guest, rows, evs).map((r) => [r.ev.id, r.asked])).toEqual([["rom", false], ["lunch", true], ["hidden", false]]);
    expect(answersFor(guest, [row("g1", "rom", { status: "confirmed" })], evs)[0].asked).toBe(true);
  });

  it("uses the overall meal and dietary notes when the meal event's saved ones are blank", () => {
    const g = { ...guest, rsvp_status: "confirmed", meal_choice: "Normal", dietary_notes: "No nuts" };
    const meals = (rows) => answersFor(g, rows).map((r) => [r.meal, r.dietary]);
    expect(meals([row("g1", "rom", { status: "confirmed" }), row("g1", "lunch", { status: "confirmed" })]))
      .toEqual([["", ""], ["Normal", "No nuts"]]);
    expect(meals([row("g1", "lunch", { status: "confirmed", meal_choice: "Halal", dietary_notes: "Nuts ok" })])[1])
      .toEqual(["Halal", "Nuts ok"]);
    expect(meals([row("g1", "lunch", { status: "declined" })])[1][0]).toBe("");
  });

  it("copes with missing data", () => {
    expect(eventAnswers(undefined, undefined, undefined, null).size).toBe(0);
  });
});

describe("rsvpFieldLocks", () => {
  it("leaves the overall fields editable until the guest has saved event answers", () => {
    expect(rsvpFieldLocks(answersFor(guest), "lunch")).toEqual({ status: false, meal: false });
    expect(rsvpFieldLocks([], "lunch")).toEqual({ status: false, meal: false });
  });
  it("locks the meal only once the meal event has a saved answer", () => {
    expect(rsvpFieldLocks(answersFor(guest, [row("g1", "rom")]), "lunch")).toEqual({ status: true, meal: false });
    expect(rsvpFieldLocks(answersFor(guest, [row("g1", "lunch")]), "lunch")).toEqual({ status: true, meal: true });
    expect(rsvpFieldLocks(answersFor(guest, [row("g1", "lunch")]), null)).toEqual({ status: true, meal: false });
  });
});

describe("eventAnswerWrite", () => {
  const now = "2026-12-24T00:00:00.000Z";
  const yes = { ...guest, rsvp_status: "confirmed", rsvp_at: "2026-01-01", meal_choice: "Normal" };

  it("saves every shown event on the first edit, so one 'no' can't decline the rest", () => {
    const { insert, updates } = eventAnswerWrite(yes, answersFor(yes), "rom", { status: "declined" }, now);
    expect(updates).toEqual([]);
    expect(insert).toEqual([
      { guest_id: "g1", event_id: "rom", invited: true, status: "declined", meal_choice: "", dietary_notes: "", responded_at: now },
      { guest_id: "g1", event_id: "lunch", invited: true, status: "confirmed", meal_choice: "Normal", dietary_notes: "", responded_at: "2026-01-01" },
    ]);
  });

  it("updates an existing answer and fills in only the missing ones", () => {
    const rows = [row("g1", "lunch", { status: "confirmed" })];
    const out = eventAnswerWrite(yes, answersFor(yes, rows), "lunch", { status: "pending" }, now);
    expect(out.updates).toEqual([{ event_id: "lunch", patch: { status: "pending", responded_at: null, meal_choice: "Normal" } }]);
    expect(out.insert.map((r) => [r.event_id, r.status, r.responded_at])).toEqual([["rom", "pending", null]]);
  });

  it("does not touch the reply time for a meal or dietary edit", () => {
    const rows = [row("g1", "rom"), row("g1", "lunch")];
    expect(eventAnswerWrite(guest, answersFor(guest, rows), "lunch", { dietary_notes: "Halal" }, now))
      .toEqual({ insert: [], updates: [{ event_id: "lunch", patch: { dietary_notes: "Halal" } }] });
  });

  it("saves the overall meal onto a blank meal event, so editing another event can't wipe it", () => {
    const g = { ...yes, dietary_notes: "No nuts" };
    const rows = [row("g1", "rom", { status: "confirmed" }), row("g1", "lunch", { status: "confirmed" })];
    const { updates } = eventAnswerWrite(g, answersFor(g, rows), "rom", { status: "declined" }, now);
    expect(updates).toEqual([
      { event_id: "lunch", patch: { meal_choice: "Normal", dietary_notes: "No nuts" } },
      { event_id: "rom", patch: { status: "declined", responded_at: now } },
    ]);
  });

  it("still lets the couple clear the meal", () => {
    const rows = [row("g1", "rom"), row("g1", "lunch", { status: "confirmed" })];
    expect(eventAnswerWrite(yes, answersFor(yes, rows), "lunch", { meal_choice: "" }, now).updates)
      .toEqual([{ event_id: "lunch", patch: { meal_choice: "" } }]);
  });
});

describe("rsvpEditPatch", () => {
  const form = {
    rsvp_status: "pending", meal_choice: "", dietary_notes: "", relationship_group: "family",
    friend_subgroup: "army", party: "bride", email: " a@example.com ", wants_to_speak: "",
  };
  const now = "2026-12-24T00:00:00.000Z";

  it("never writes back a stale status, meal or dietary note that the events own", () => {
    expect(rsvpEditPatch(form, { rsvp_status: "confirmed" }, { status: true, meal: true }, now)).toEqual({
      relationship_group: "family", friend_subgroup: "", party: "bride", email: "a@example.com", wants_to_speak: "",
    });
  });
  it("saves every field and stamps a changed status when nothing is locked", () => {
    const patch = rsvpEditPatch({ ...form, rsvp_status: "declined" }, { rsvp_status: "pending" }, { status: false, meal: false }, now);
    expect(patch).toMatchObject({ rsvp_status: "declined", rsvp_at: now, meal_choice: "", dietary_notes: "" });
  });
  it("does not stamp an unchanged status", () => {
    expect(rsvpEditPatch(form, {}, { status: false, meal: false }, now)).not.toHaveProperty("rsvp_at");
  });
});

describe("applyRsvpMirror", () => {
  const g = { ...guest, name: "Ann", meal_choice: "Old", dietary_notes: "Old note" };
  const rows = [row("g1", "lunch", { status: "confirmed", meal_choice: "Halal", dietary_notes: "No nuts", responded_at: "2026-01-01" })];

  it("derives the overall answer from the guest's event answers", () => {
    expect(applyRsvpMirror(g, rows, "lunch")).toMatchObject({
      name: "Ann", rsvp_status: "confirmed", meal_choice: "Halal", dietary_notes: "No nuts", rsvp_at: "2026-01-01",
    });
  });
  it("keeps the meal and dietary notes when no meal event is chosen", () => {
    expect(applyRsvpMirror(g, rows, null)).toMatchObject({ rsvp_status: "confirmed", meal_choice: "Old", dietary_notes: "Old note" });
  });
  it("leaves a guest with no event rows of their own alone", () => {
    expect(applyRsvpMirror({ ...g, id: "g2" }, rows, "lunch")).toEqual({ ...g, id: "g2" });
  });
});
