// The wedding day as an RFC 5545 .ics calendar, or a Google Calendar link. The
// .ics is used by both the "Add to Calendar" link and the confirmation email, with one stable UID, so a guest
// who opens both gets a single entry in calendars that match on UID.
import { coupleName } from "./coupleName.js";

// How long the day runs after its last start time (usually the meal).
const LAST_PART_MINUTES = 3 * 60;
const MINUTE = 60_000;

const stamp = (d) => d.toISOString().replace(/[-:]|\.\d+/g, ""); // 20271212T030000Z
const day = (d) => stamp(d).slice(0, 8);

const escapeText = (v) => v.replace(/[\\;,]/g, "\\$&").replace(/\r\n|\r|\n/g, "\\n");

const byteLength = (s) => new TextEncoder().encode(s).length;

// Lines are limited to 75 bytes; continuations start with a space. Iterating the
// string keeps multi-byte characters whole.
function foldLine(line) {
  let out = "";
  let size = 0;
  for (const ch of line) {
    const n = byteLength(ch);
    if (size + n > 75) {
      out += "\r\n ";
      size = 1;
    }
    out += ch;
    size += n;
  }
  return out;
}

// `local` holds a wall-clock time in its UTC fields; returns the real instant at
// which clocks in `timeZone` show it. Null for a missing or unknown zone.
function zonedToUtc(local, timeZone) {
  if (!timeZone) return null;
  try {
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric",
    });
    const offsetAt = (ms) => {
      const p = Object.fromEntries(fmt.formatToParts(ms).map((x) => [x.type, Number(x.value)]));
      return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - ms;
    };
    const wall = local.getTime();
    // The second pass corrects the offset when a clock change falls in between.
    const guess = wall - offsetAt(wall);
    return new Date(wall - offsetAt(guess));
  } catch {
    return null;
  }
}

// [start, end] as iCalendar values, which Google's link also takes.
function when(wedding) {
  const midnight = Date.parse(`${wedding.wedding_date.slice(0, 10)}T00:00:00Z`);
  // The tea ceremony is usually family-only, so it counts only when nothing else does.
  const main = [wedding.ceremony_time, wedding.dinner_time].filter(Boolean);
  const starts = (main.length ? main : [wedding.tea_ceremony_time].filter(Boolean)).map((t) => {
    const [h, m] = t.split(":").map(Number);
    return midnight + (h * 60 + m) * MINUTE;
  });
  if (starts.length === 0) {
    // An all-day DTEND is exclusive, so it is the day after.
    return [day(new Date(midnight)), day(new Date(midnight + 24 * 60 * MINUTE))];
  }
  const local = [new Date(Math.min(...starts)), new Date(Math.max(...starts) + LAST_PART_MINUTES * MINUTE)];
  const utc = local.map((d) => zonedToUtc(d, wedding.wedding_timezone));
  // Without a usable zone, leave the times as plain local ones (no trailing Z).
  return utc.every(Boolean) ? utc.map(stamp) : local.map((d) => stamp(d).slice(0, -1));
}

function eventText(wedding, fallbackSummary) {
  const couple = coupleName(wedding);
  return {
    summary: couple ? `${couple}'s Wedding` : fallbackSummary,
    location: [wedding.venue_name, ...(wedding.venue_address || "").split(/[\r\n]+/)]
      .map((s) => (s || "").trim()).filter(Boolean).join(", "),
  };
}

/**
 * The wedding with only the times that apply to one guest: a tea ceremony,
 * solemnisation or meal time is dropped when it belongs to an event they aren't
 * going to. A time no event starts at stays, since nothing says the guest will miss it.
 */
export function weddingForGuest(wedding, events, isAttending) {
  if (!wedding) return wedding;
  const sameDay = (events || []).filter((e) => !e.event_date || e.event_date === wedding.wedding_date);
  const applies = (time) => {
    const at = sameDay.filter((e) => e.start_time && e.start_time.slice(0, 5) === time?.slice(0, 5));
    return at.length === 0 || at.some((e) => isAttending(e.id));
  };
  const times = Object.fromEntries(["tea_ceremony_time", "ceremony_time", "dinner_time"]
    .map((key) => [key, applies(wedding[key]) ? wedding[key] : null]));
  return Object.values(times).some(Boolean) ? { ...wedding, ...times } : wedding;
}

/**
 * @param {object} wedding  A `weddings` row (or get_wedding_config's version of it).
 * @param {string} fallbackSummary  Event title when the couple's names are blank.
 * @returns {string|null}  The .ics text, or null without a wedding date.
 */
export function buildWeddingIcs(wedding, fallbackSummary = "Wedding", now = new Date()) {
  if (!wedding?.wedding_date) return null;
  const { summary, location } = eventText(wedding, fallbackSummary);
  const [start, end] = when(wedding);
  const type = start.length === 8 ? ";VALUE=DATE" : "";
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//WeddingTracker//EN",
    "BEGIN:VEVENT",
    `UID:${wedding.id || wedding.slug || wedding.wedding_date}-wedding@weddingtracker`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART${type}:${start}`,
    `DTEND${type}:${end}`,
    `SUMMARY:${escapeText(summary)}`,
    ...(location ? [`LOCATION:${escapeText(location)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ].map((l) => `${foldLine(l)}\r\n`).join("");
}

/** A link that opens Google Calendar with the event filled in, or null without a wedding date. */
export function googleCalendarUrl(wedding, fallbackSummary = "Wedding") {
  if (!wedding?.wedding_date) return null;
  const { summary, location } = eventText(wedding, fallbackSummary);
  const query = new URLSearchParams({ action: "TEMPLATE", text: summary, dates: when(wedding).join("/"), location });
  return `https://calendar.google.com/calendar/render?${query}`;
}
