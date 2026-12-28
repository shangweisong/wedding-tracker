import { DEFAULT_MEALS } from "../lib/mealOptions.js";

// The default meals are translated; the couple's own are shown as typed.
export const mealLabel = (meal, t) => (DEFAULT_MEALS.includes(meal) ? t(`rsvp.meal.${meal}`) : meal);

export function formatDate(dateStr, dtLocale = "en-GB") {
  if (!dateStr) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Intl.DateTimeFormat(dtLocale, { day: "numeric", month: "short", year: "numeric" })
    .format(new Date(y, m - 1, d));
}

// 'HH:MM' → localized 12-hour label (e.g. "2:00 PM"). Empty string if unset.
export function formatEventTime(hhmm, dtLocale = "en-GB") {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  return new Intl.DateTimeFormat(dtLocale, { hour: "numeric", minute: "2-digit", hour12: true })
    .format(new Date(2000, 0, 1, h, m));
}
