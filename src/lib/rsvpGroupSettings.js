// RSVP form settings the couple can vary by relationship group. Like event
// audiences they only shape the form: guests pick their own group.
import { EVENT_AUDIENCES } from "./eventVisibility.js";

// Also the cap in submit_rsvp / submit_rsvp_events.
export const MAX_PLUS_ONES = 6;

/**
 * How many additional guests each relationship group may bring, from
 * `weddings.plus_one_limits`. A group without a usable saved limit gets the
 * default: none for colleagues, the maximum for everyone else.
 */
export function plusOneLimits(saved) {
  return Object.fromEntries(EVENT_AUDIENCES.map((group) => {
    const n = saved?.[group];
    const usable = Number.isInteger(n) && n >= 0 && n <= MAX_PLUS_ONES;
    return [group, usable ? n : group === "colleagues" ? 0 : MAX_PLUS_ONES];
  }));
}

/** One guest's limit. No answer, and "It's complicated", count as Other. */
export function plusOneLimitFor(saved, relationshipGroup) {
  const limits = plusOneLimits(saved);
  return limits[relationshipGroup] ?? limits.other;
}

/** The groups asked about giving a speech, from `weddings.speech_groups`; everyone until it is set. */
export function speechGroups(saved) {
  return Array.isArray(saved) ? EVENT_AUDIENCES.filter((g) => saved.includes(g)) : EVENT_AUDIENCES;
}

/** Whether this guest is asked. No answer, and "It's complicated", count as Other. */
export function asksForSpeech(saved, relationshipGroup) {
  return speechGroups(saved).includes(EVENT_AUDIENCES.includes(relationshipGroup) ? relationshipGroup : "other");
}
