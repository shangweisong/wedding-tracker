// Per-event RSVP statistics for the admin RSVP tab: a pure tally of the answers
// built by eventAnswers(). Every person counts, additional guests included.

/**
 * @param {Array<{id:string,name?:string}>} events
 * @param {Map<string, Array<{ev:{id:string},status:string,meal?:string,asked:boolean}>>} answers
 * @returns one entry per event, in the input order. Meals are tallied for people
 *   who are coming; `mealsNotSet` is how many of them have none recorded.
 */
export function aggregateEventStats(events, answers) {
  const stats = new Map((Array.isArray(events) ? events : []).map((e) => [e.id, {
    eventId: e.id, name: e.name ?? "", confirmed: 0, declined: 0, pending: 0, mealCounts: {}, mealsNotSet: 0,
  }]));

  for (const list of answers?.values() ?? []) {
    for (const { ev, status, meal, asked } of list) {
      const s = stats.get(ev.id);
      if (!s || !asked) continue;
      if (status === "confirmed") {
        s.confirmed += 1;
        const m = (meal ?? "").trim();
        if (m) s.mealCounts[m] = (s.mealCounts[m] || 0) + 1;
        else s.mealsNotSet += 1;
      } else if (status === "declined") s.declined += 1;
      else s.pending += 1;
    }
  }
  return [...stats.values()];
}
