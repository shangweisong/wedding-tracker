// Per-event answers for the admin RSVP tab. Every guest is asked about every
// active event (narrowed by the event's "Show to" setting), so answers exist for
// guests who have not replied per event too: their overall RSVP stands in.
//
// Once a guest has saved event answers, the database works out their overall
// status (and, from the chosen meal event, meal and dietary notes) from those.
// The edit panel must not write its own copy of those fields over the result.
import { deriveLegacyRsvp } from "./rsvpMirror.js";
import { visibleEventsFor } from "./eventVisibility.js";

const list = (v) => (Array.isArray(v) ? v : []);

/**
 * Map of guest id → that guest's answer per event:
 *   own    a saved per-event answer exists
 *   asked  the event applies to them, so they belong in its counts
 * A saved answer is listed even when the event is hidden or no longer shown to
 * the guest, because it still counts towards their overall status.
 *
 * A blank meal or dietary note on the meal event falls back to the overall one.
 * The mirror trigger keeps the two equal, so they only differ on older data; such
 * a row carries the values it lacks in `missing`, for eventAnswerWrite to save.
 */
export function eventAnswers(guests, events, eventRsvps, primaryMealEventId) {
  const saved = new Map();
  for (const r of list(eventRsvps)) {
    if (r.invited === false) continue;
    if (!saved.has(r.guest_id)) saved.set(r.guest_id, new Map());
    saved.get(r.guest_id).set(r.event_id, r);
  }
  const byId = new Map(list(guests).map((g) => [g.id, g]));
  const active = list(events).filter((e) => e.is_active !== false);

  return new Map(list(guests).map((g) => {
    const mine = saved.get(g.id);
    const main = byId.get(g.primary_guest_id) || g;
    const shown = new Set(visibleEventsFor(active, main.relationship_group).map((e) => e.id));
    const rows = list(events)
      .filter((ev) => shown.has(ev.id) || mine?.has(ev.id))
      .map((ev) => {
        const own = mine?.get(ev.id);
        // With some events answered, a missing one was never asked: pending. With
        // none answered, the overall RSVP is all we know, so it covers each event.
        const status = own ? own.status : mine ? "pending" : g.rsvp_status || "pending";
        const overall = ev.id === primaryMealEventId && (own || !mine);
        const meal = own?.meal_choice || (overall && status === "confirmed" ? g.meal_choice : "") || "";
        const dietary = own?.dietary_notes || (overall ? g.dietary_notes : "") || "";
        return {
          ev,
          own: !!own,
          status,
          asked: shown.has(ev.id) || (status === "confirmed" && ev.is_active !== false),
          meal,
          dietary,
          missing: own ? {
            ...(meal && !own.meal_choice ? { meal_choice: meal } : {}),
            ...(dietary && !own.dietary_notes ? { dietary_notes: dietary } : {}),
          } : {},
        };
      });
    return [g.id, rows];
  }));
}

/** Which overall fields are worked out from saved event answers. */
export function rsvpFieldLocks(rows, primaryMealEventId) {
  return {
    status: rows.some((r) => r.own),
    meal: !!primaryMealEventId && rows.some((r) => r.own && r.ev.id === primaryMealEventId),
  };
}

/**
 * The writes for one per-event edit: rows to insert, and updates to saved ones.
 * The first edit saves the guest's other events as currently shown; otherwise a
 * lone "no" would decline them overall. Values `missing` from a saved row are
 * filled in too, or the mirror trigger would copy the blank over the overall one.
 */
export function eventAnswerWrite(guest, rows, eventId, patch, now = new Date().toISOString()) {
  const stamp = !patch.status ? {} : { responded_at: patch.status === "pending" ? null : now };
  const change = { ...patch, ...stamp };
  const insert = rows.filter((r) => !r.own).map((r) => ({
    guest_id: guest.id,
    event_id: r.ev.id,
    invited: true,
    status: r.status,
    meal_choice: r.meal,
    dietary_notes: r.dietary,
    responded_at: r.status === "pending" ? null : guest.rsvp_at ?? null,
    ...(r.ev.id === eventId ? change : {}),
  }));
  const updates = rows.filter((r) => r.own)
    .map((r) => ({ event_id: r.ev.id, patch: { ...r.missing, ...(r.ev.id === eventId ? change : {}) } }))
    .filter((u) => Object.keys(u.patch).length > 0)
    // The edit goes last, so a failure in between can't lose a filled-in value.
    .sort((a, b) => (a.event_id === eventId) - (b.event_id === eventId));
  return { insert, updates };
}

/** The `guests` patch for the panel's Save button, leaving out locked fields. */
export function rsvpEditPatch(form, guest, locks, now = new Date().toISOString()) {
  const patch = {
    relationship_group: form.relationship_group,
    friend_subgroup: form.relationship_group === "friends" ? form.friend_subgroup : "",
    party: form.party,
    email: form.email.trim(),
    wants_to_speak: form.wants_to_speak,
  };
  if (!locks.status) {
    patch.rsvp_status = form.rsvp_status;
    if (form.rsvp_status !== (guest.rsvp_status || "pending")) patch.rsvp_at = now;
  }
  if (!locks.meal) {
    patch.meal_choice = form.meal_choice;
    patch.dietary_notes = form.dietary_notes;
  }
  return patch;
}

/** The guest as the database trigger will leave them, for an instant update. */
export function applyRsvpMirror(guest, eventRsvps, primaryMealEventId) {
  const derived = deriveLegacyRsvp(list(eventRsvps).filter((r) => r.guest_id === guest.id), primaryMealEventId);
  if (!derived) return guest;
  const { rsvp_status, rsvp_at, meal_choice, dietary_notes } = derived;
  return { ...guest, rsvp_status, rsvp_at, ...(primaryMealEventId ? { meal_choice, dietary_notes } : {}) };
}
