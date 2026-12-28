import { eventAnswers } from "../../src/lib/eventEdit.js";
import { weddingForGuest } from "../../src/lib/weddingIcs.js";

// Load active events + per-guest RSVP rows once for a batch of guests (used by
// send-reminders to avoid N+1 round trips). Returns null on error so callers
// fall back gracefully to the full-day wedding schedule.
export async function preloadAttendedContext(supabase, wedding, guestIds) {
  if (!wedding.enable_smart_rsvp || !guestIds.length) return null;
  const [events, rsvps] = await Promise.all([
    supabase.from("wedding_events").select("id, event_date, start_time, is_active, audience_groups").eq("is_active", true),
    supabase.from("guest_event_rsvps").select("guest_id, event_id, invited, status").in("guest_id", guestIds),
  ]);
  const error = events.error || rsvps.error;
  if (error) {
    console.error("[attended-wedding] event lookup failed:", error.message || error);
    return null;
  }
  return { events: events.data, rsvps: rsvps.data };
}

// With per-event RSVP, leaves out the times of events the guest isn't going to. If
// the events can't be read, the full day is better than no email.
export async function weddingAsAttended(supabase, wedding, guest, preloaded) {
  if (!wedding.enable_smart_rsvp) return wedding;
  let eventsData;
  let rsvpsData;
  if (preloaded !== undefined) {
    if (!preloaded) return wedding;
    eventsData = preloaded.events;
    rsvpsData = preloaded.rsvps;
  } else {
    const [events, rsvps] = await Promise.all([
      supabase.from("wedding_events").select("id, event_date, start_time, is_active, audience_groups").eq("is_active", true),
      supabase.from("guest_event_rsvps").select("guest_id, event_id, invited, status").eq("guest_id", guest.id),
    ]);
    const error = events.error || rsvps.error;
    if (error) {
      console.error("[attended-wedding] event lookup failed:", error.message || error);
      return wedding;
    }
    eventsData = events.data;
    rsvpsData = rsvps.data;
  }
  const going = new Set((eventAnswers([guest], eventsData, rsvpsData, null).get(guest.id) || [])
    .filter((r) => r.status === "confirmed").map((r) => r.ev.id));
  return weddingForGuest(wedding, eventsData, (id) => going.has(id));
}
