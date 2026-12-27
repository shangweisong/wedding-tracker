export const MEAL_OPTIONS = [
  { value: "Halal", labelKey: "rsvp.meal.Halal" },
  { value: "Vegetarian", labelKey: "rsvp.meal.Vegetarian" },
  { value: "Normal", labelKey: "rsvp.meal.Normal" },
];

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
