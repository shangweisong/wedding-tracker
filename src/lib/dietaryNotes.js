// Which guests stated a real dietary restriction, for the admin RSVP tab.
// The RSVP question is free text, so many guests answer it with "NIL" or "No".

// An answer is only dropped when every word of it is on these lists. Anything
// else is kept ("No pork", "None, but my wife is vegetarian"): showing a
// pointless note is harmless, hiding an allergy is not.
const NONE = new Set(["no", "none", "nil", "na", "nope", "nah", "nothing", "null", "tiada"]);
const FILLER = new Set([
  "any", "special", "specific", "particular", "known", "food", "diet", "dietary",
  "allergy", "allergies", "restriction", "restrictions", "requirement", "requirements",
  "request", "requests", "need", "needs", "preference", "preferences", "issue", "issues",
  "and", "or", "at", "all", "for", "me", "us", "thanks", "thank", "you",
  "alahan", "makanan",
]);
// Whole answers, with spaces and punctuation removed.
const NONE_PHRASES = new Set([
  "notapplicable", "tidak", "tidakada", "takada", "takde",
  "なし", "無し", "ない", "いいえ", "ありません", "特になし", "特に無し", "特にない", "特にありません",
  "없음", "없어요", "없습니다", "아니요", "아니오", "특별히없음", "특별히없습니다",
  "否", "不用", "不需要",
]);
const NONE_ZH = /^(?:暂无|暫無|无|無|没有|沒有|没|沒)(?:任何|特别|特別|特殊|食物|饮食|飲食)*(?:过敏|過敏|忌口|禁忌|限制|要求|需求)?$/;

/** True when the text says something other than "none". */
export function isStatedRestriction(text) {
  const words = String(text ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\bn\s*[/.\\]\s*a\b/g, "na")
    .replace(/[\p{P}\s]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  if (!words.length) return false;
  const joined = words.join("");
  if (NONE_PHRASES.has(joined) || NONE_ZH.test(joined)) return false;
  const answer = /^(i|we) have /.test(words.join(" ")) ? words.slice(2) : words;
  return !(NONE.has(answer[0]) && answer.every((w) => NONE.has(w) || FILLER.has(w)));
}

/**
 * Guests who stated a restriction and may still be eating, sorted by name.
 * Notes come from each meal event the guest hasn't declined, plus the overall
 * note; the same text on several events is listed once.
 *
 * @param {Array} guests
 * @param {Map<string, Array>} answers  from eventAnswers(); empty without per-event RSVP
 * @param {string|null} primaryMealEventId
 * @returns {Array<{guest: object, notes: Array<{text: string, events: string[]}>}>}
 */
export function dietaryList(guests, answers, primaryMealEventId) {
  return (guests || [])
    .filter((g) => g.rsvp_status !== "declined")
    .map((guest) => {
      const rows = answers?.get(guest.id) || [];
      const notes = new Map(); // text → names of the events it was given for
      const add = (raw, eventName) => {
        const text = String(raw ?? "").trim();
        if (!isStatedRestriction(text)) return;
        if (!notes.has(text)) notes.set(text, []);
        if (eventName) notes.get(text).push(eventName);
      };
      for (const { ev, status, dietary } of rows) {
        const servesMeal = ev.requires_meal || ev.id === primaryMealEventId;
        if (servesMeal && ev.is_active !== false && status !== "declined") add(dietary, ev.name || "Untitled");
      }
      // The overall note mirrors the main meal event's, so it goes with that meal.
      const mainMeal = rows.find((r) => r.ev.id === primaryMealEventId);
      if (mainMeal?.status !== "declined") add(guest.dietary_notes);
      return { guest, notes: [...notes].map(([text, events]) => ({ text, events })) };
    })
    .filter((entry) => entry.notes.length > 0)
    .sort((a, b) => a.guest.name.localeCompare(b.guest.name));
}
