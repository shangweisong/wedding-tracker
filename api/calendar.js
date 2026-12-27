import { supabaseAdmin } from "./_lib/supabaseAdmin.js";
import { buildWeddingIcs, weddingForGuest } from "../src/lib/weddingIcs.js";

// The wedding as a calendar file, for the RSVP confirmation screen. Public: it
// holds only what get_wedding_config already gives any visitor. `events` lists the
// ids of the events a guest is going to; nothing in the link identifies the guest.
export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") return res.status(405).end();

  const supabase = supabaseAdmin();
  const { data: wedding, error } = await supabase
    .from("weddings")
    .select("id, bride_name, groom_name, name_order, wedding_date, tea_ceremony_time, ceremony_time, dinner_time, venue_name, venue_address, wedding_timezone, enable_smart_rsvp")
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error("[calendar] wedding lookup failed:", error.message || error);
    return res.status(500).end();
  }

  const ids = String(req.query?.events ?? "").split(",").filter(Boolean);
  let attended = wedding;
  if (wedding?.enable_smart_rsvp && ids.length > 0) {
    const events = await supabase.from("wedding_events").select("id, event_date, start_time").eq("is_active", true);
    // The full day is better than no calendar entry.
    if (events.error) console.error("[calendar] event lookup failed:", events.error.message || events.error);
    else attended = weddingForGuest(wedding, events.data, (id) => ids.includes(id));
  }

  const ics = buildWeddingIcs(attended);
  if (!ics) return res.status(404).end();
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  // Inline, so phones can offer to add the event instead of saving a file.
  res.setHeader("Content-Disposition", 'inline; filename="wedding.ics"');
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).send(ics);
}
