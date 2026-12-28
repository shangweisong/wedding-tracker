import { buildWeddingIcs, googleCalendarUrl, weddingForGuest } from "../lib/weddingIcs.js";

// The wedding's .ics as a self-contained link, or null without a wedding date.
export function buildIcsDataUrl(wedding, fallbackSummary) {
  const ics = buildWeddingIcs(wedding, fallbackSummary);
  return ics && "data:text/calendar;charset=utf-8," + encodeURIComponent(ics);
}

/**
 * The confirmation screen's calendar links, or null without a wedding date. With
 * per-event RSVP, `answers` ({ eventId: status }) leaves out the times of events
 * the guest isn't going to.
 *
 * `file` is a real address (api/calendar.js), because phones tend to just download
 * a data: link instead of offering to add the event. The demo has no server.
 */
export function calendarLinks(wedding, { fallbackSummary, events = [], answers = {}, demo = false } = {}) {
  if (!wedding?.wedding_date) return null;
  const going = events.filter((e) => answers[e.id] === "confirmed").map((e) => e.id);
  const attended = weddingForGuest(wedding, events, (id) => going.includes(id));
  return {
    file: demo
      ? buildIcsDataUrl(attended, fallbackSummary)
      : `/api/calendar${going.length ? `?events=${going.map(encodeURIComponent).join(",")}` : ""}`,
    google: googleCalendarUrl(attended, fallbackSummary),
  };
}
