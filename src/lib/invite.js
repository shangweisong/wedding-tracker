// Digital invite: pure content and text-fitting helpers. The canvas drawing
// lives in src/admin/drawInvite.js.
import { coupleParts } from "./coupleName.js";
import { getMealType } from "./mealType.js";
import { cleanPin } from "./openRsvp.js";
import { buildRsvpLink } from "./rsvpLink.js";
import { translate } from "../i18n/index.jsx";
import { localizeWedding } from "../i18n/content.js";

const clean = (v) => String(v ?? "").trim();

export const INVITE_LANGUAGES = [
  { id: "en", label: "English", locale: "en", bilingual: false },
  { id: "zh-CN", label: "简体中文", locale: "zh-CN", bilingual: false },
  { id: "zh-TW", label: "繁體中文", locale: "zh-TW", bilingual: false },
  { id: "en+zh-CN", label: "English + 简体中文", locale: "zh-CN", bilingual: true },
  { id: "en+zh-TW", label: "English + 繁體中文", locale: "zh-TW", bilingual: true },
  { id: "ms", label: "Bahasa Melayu", locale: "ms", bilingual: false },
  { id: "ja", label: "日本語", locale: "ja", bilingual: false },
  { id: "ko", label: "한국어", locale: "ko", bilingual: false },
];

export function resolveInviteLanguage(id) {
  return INVITE_LANGUAGES.find((l) => l.id === id) || INVITE_LANGUAGES[0];
}

// Append ?lang=<code> to non-English guest URLs so scanning a localized QR
// opens the wedding page or RSVP form directly in that language.
export function withLangParam(url, locale) {
  if (!url || !locale || locale === "en") return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}lang=${encodeURIComponent(locale)}`;
}

// Distinguish downloaded PNG files per language (English keeps the base name).
export function inviteFilename(baseFilename, languageId) {
  if (!baseFilename || !languageId || languageId === "en") return baseFilename;
  const suffix = languageId.replace(/\+/g, "-");
  return baseFilename.replace(/(\.png)?$/i, `-${suffix}.png`);
}

// True when the couple has entered at least one manual translation for the
// invite-visible wedding fields (names or venue) in Wedding Page → Translations.
export function hasInviteLocaleContent(wedding, locale) {
  if (!locale || locale === "en") return true;
  const tr = wedding?.content_translations?.[locale];
  if (!tr || typeof tr !== "object") return false;
  return ["bride_name", "groom_name", "venue_name", "venue_address"]
    .some((k) => clean(tr[k]) !== "");
}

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
export function formatInviteDate(value, locale = "en") {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(clean(value));
  if (!m) return "";
  const [year, month, day] = m.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  if (!locale || locale === "en") {
    const part = (opts) => date.toLocaleDateString("en-GB", { ...opts, timeZone: "UTC" });
    return `${part({ weekday: "long" })}, ${day} ${part({ month: "long" })} ${year}`;
  }
  const formatted = date.toLocaleDateString(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  // Add a breathing space before the weekday in Chinese ("2026年12月12日 星期六").
  return formatted.replace(/日(?=星期)/, "日 ");
}

// The PINs guests are asked for on the wedding site, labelled as they are there.
// Values are couple-only data, so a helper's `wedding` has the flags but no PINs.
function activePins(wedding, photowallAvailable, { locale = "en", bilingual = false } = {}) {
  const labelFor = (key) => (
    bilingual && locale !== "en"
      ? `${translate("en", key)} · ${translate(locale, key)}`
      : translate(locale, key)
  );
  return [
    { label: labelFor("invite.pin.rsvp"), on: wedding?.enable_open_rsvp, value: cleanPin(wedding?.rsvp_pin) },
    { label: labelFor("invite.pin.photowall"), on: photowallAvailable && wedding?.enable_photowall, value: cleanPin(wedding?.photowall_pin) },
  ].filter((p) => p.on);
}

// "Lunch at 12:00 PM" in English/Malay, or "午宴 · 12:00" in CJK locales.
function mealLine(time, locale = "en") {
  const m = /^(\d{2}):(\d{2})/.exec(clean(time));
  if (!m) return "";
  const hour = Number(m[1]);
  const type = getMealType(time);
  const meal = translate(locale, `invite.meal.${type}`);
  const isCjk = /^(zh|ja|ko)\b/.test(locale || "");
  const timeText = isCjk
    ? `${String(hour).padStart(2, "0")}:${m[2]}`
    : `${hour % 12 || 12}:${m[2]} ${hour < 12 ? "AM" : "PM"}`;
  return translate(locale, "invite.mealAt", { meal, time: timeText });
}

// The meal is the only time given. Others are left out on purpose: with per-event
// RSVP they could reveal events this guest isn't invited to.
export function inviteContent({
  wedding,
  guest,
  origin,
  photowallAvailable = true,
  locale = "en",
  bilingual = false,
}) {
  const effectiveLocale = locale || "en";
  const isBilingual = !!bilingual && effectiveLocale !== "en";
  const primaryLocale = isBilingual ? "en" : effectiveLocale;
  const primaryWedding = localizeWedding(wedding, primaryLocale);
  const localizedWedding = localizeWedding(wedding, effectiveLocale);

  const codeLabel = (key) => (
    isBilingual
      ? `${translate("en", key)} · ${translate(effectiveLocale, key)}`
      : translate(effectiveLocale, key)
  );
  const siteUrl = withLangParam(buildWeddingSiteLink(origin, wedding?.slug), effectiveLocale);
  const codes = [{ label: codeLabel("invite.code.site"), url: siteUrl }];
  if (guest?.rsvp_token) {
    codes.push({
      label: codeLabel("invite.code.rsvp"),
      url: withLangParam(buildRsvpLink(origin, guest.rsvp_token), effectiveLocale),
    });
  }

  const primaryNames = coupleParts(primaryWedding);
  const primaryVenue = clean(primaryWedding?.venue_name);
  const primaryAddress = clean(primaryWedding?.venue_address);

  let secondary = null;
  if (isBilingual) {
    const locNames = coupleParts(localizedWedding);
    const locVenue = clean(localizedWedding?.venue_name);
    const locAddress = clean(localizedWedding?.venue_address);
    const namesDiffer = locNames[0] !== primaryNames[0] || locNames[1] !== primaryNames[1];
    secondary = {
      locale: effectiveLocale,
      eyebrow: translate(effectiveLocale, "invite.eyebrow"),
      names: namesDiffer ? locNames : null,
      greeting: guest ? "" : translate(effectiveLocale, "invite.greetingAll"),
      inviteLine: translate(effectiveLocale, "invite.line"),
      date: formatInviteDate(wedding?.wedding_date, effectiveLocale),
      meal: mealLine(wedding?.dinner_time, effectiveLocale),
      venue: locVenue && locVenue !== primaryVenue ? locVenue : "",
      address: locAddress && locAddress !== primaryAddress ? locAddress : "",
    };
  }

  return {
    locale: effectiveLocale,
    bilingual: isBilingual,
    eyebrow: translate(primaryLocale, "invite.eyebrow"),
    names: primaryNames,
    greeting: guest
      ? translate(primaryLocale, "invite.greetingGuest", { name: clean(guest.name) })
      : translate(primaryLocale, "invite.greetingAll"),
    inviteLine: translate(primaryLocale, "invite.line"),
    date: formatInviteDate(wedding?.wedding_date, primaryLocale),
    meal: mealLine(wedding?.dinner_time, primaryLocale),
    venue: primaryVenue,
    address: primaryAddress,
    secondary,
    codes,
    pins: activePins(wedding, photowallAvailable, { locale: effectiveLocale, bilingual: isBilingual })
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
