// Digital invite: pure content and text-fitting helpers. The canvas drawing
// lives in src/admin/drawInvite.js.
import { coupleParts } from "./coupleName.js";
import { getMealType } from "./mealType.js";
import { cleanPin } from "./openRsvp.js";
import { buildRsvpLink } from "./rsvpLink.js";

const clean = (v) => String(v ?? "").trim();

export function buildWeddingSiteLink(origin, slug) {
  const s = clean(slug);
  return s ? `${origin}/wedding/${encodeURIComponent(s)}` : "";
}

// Same-site link for guests, empty until the page is published (a draft page
// would greet them with its "not published" banner).
export function publishedWeddingPath(wedding) {
  return wedding?.is_published ? buildWeddingSiteLink("", wedding.slug) : "";
}

// The printed sheet's card for invites without a name. Before a wedding page URL
// is saved it falls back to the general RSVP form, labelled as what it opens.
export function sheetLeadCode(origin, wedding) {
  const site = buildWeddingSiteLink(origin, wedding?.slug);
  return site ? { label: "Wedding Site", url: site } : { label: "RSVP here", url: buildRsvpLink(origin) };
}

// wedding_date is a bare calendar date, so format it in UTC throughout; local
// parsing would shift the day for couples west of Greenwich.
export function formatInviteDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(clean(value));
  if (!m) return "";
  const [year, month, day] = m.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  const part = (opts) => date.toLocaleDateString("en-GB", { ...opts, timeZone: "UTC" });
  return `${part({ weekday: "long" })}, ${day} ${part({ month: "long" })} ${year}`;
}

// The PINs guests are asked for on the wedding site, labelled as they are there.
// Values are couple-only data, so a helper's `wedding` has the flags but no PINs.
function activePins(wedding, photowallAvailable) {
  return [
    { label: "RSVP PIN", on: wedding?.enable_open_rsvp, value: cleanPin(wedding?.rsvp_pin) },
    { label: "Photowall PIN", on: photowallAvailable && wedding?.enable_photowall, value: cleanPin(wedding?.photowall_pin) },
  ].filter((p) => p.on);
}

// "Lunch at 12:00 PM", from a 24-hour time.
function mealLine(time) {
  const m = /^(\d{2}):(\d{2})/.exec(clean(time));
  if (!m) return "";
  const hour = Number(m[1]);
  const type = getMealType(time);
  return `${type[0].toUpperCase()}${type.slice(1)} at ${hour % 12 || 12}:${m[2]} ${hour < 12 ? "AM" : "PM"}`;
}

// The meal is the only time given. Others are left out on purpose: with per-event
// RSVP they could reveal events this guest isn't invited to.
export function inviteContent({ wedding, guest, origin, photowallAvailable = true }) {
  const codes = [{ label: "Wedding Site", url: buildWeddingSiteLink(origin, wedding?.slug) }];
  if (guest?.rsvp_token) {
    codes.push({ label: "RSVP here", url: buildRsvpLink(origin, guest.rsvp_token) });
  }
  return {
    names: coupleParts(wedding),
    greeting: guest ? `Dear ${clean(guest.name)},` : "Dear family and friends,",
    date: formatInviteDate(wedding?.wedding_date),
    meal: mealLine(wedding?.dinner_time),
    venue: clean(wedding?.venue_name),
    address: clean(wedding?.venue_address),
    codes,
    pins: activePins(wedding, photowallAvailable)
      .filter((p) => p.value)
      .map(({ label, value }) => ({ label, value })),
  };
}

// `blocking` means there is no valid invite to send; `warnings` still allow it.
export function inviteProblems(wedding, { photowallAvailable = true } = {}) {
  const blocking = [];
  const warnings = [];
  if (!coupleParts(wedding).every(Boolean)) blocking.push("Add both of your names in Wedding Setup.");
  if (!clean(wedding?.slug)) blocking.push("Save your wedding page URL in the Wedding Page settings.");
  if (blocking.length) return { blocking, warnings };
  if (!wedding.is_published) warnings.push("Your wedding page isn't published yet. Publish it before sending invites.");
  if (!formatInviteDate(wedding.wedding_date)) warnings.push("No wedding date is set, so the invite leaves it out.");
  if (!clean(wedding.venue_name)) warnings.push("No venue is set, so the invite leaves it out.");
  for (const { label, value } of activePins(wedding, photowallAvailable)) {
    if (!value) warnings.push(`The ${label} isn't available, so the invite leaves it out. Sign in as the couple and check it in Wedding Setup.`);
  }
  return { blocking, warnings };
}

// `measure(text, size)` returns the rendered width at that font size.
export function fitFontSize(text, { max, min, width, measure }) {
  let size = max;
  while (size > min && measure(text, size) > width) size -= 1;
  return size;
}

// `measure(text)` returns the rendered width. Words wider than a line (or
// scripts without spaces) are broken by character.
export function wrapText(text, { width, maxLines, measure }) {
  const lines = [];
  let line = "";
  for (const word of clean(text).split(/\s+/).filter(Boolean)) {
    const joined = line ? `${line} ${word}` : word;
    if (measure(joined) <= width) {
      line = joined;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const ch of word) {
      if (line && measure(line + ch) > width) {
        lines.push(line);
        line = "";
      }
      line += ch;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;

  const kept = lines.slice(0, maxLines);
  let last = Array.from(kept[maxLines - 1]);
  while (last.length && measure(`${last.join("")}…`) > width) last = last.slice(0, -1);
  kept[maxLines - 1] = `${last.join("").trimEnd()}…`;
  return kept;
}
