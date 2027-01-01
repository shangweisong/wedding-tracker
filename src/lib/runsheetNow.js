import { localDateISO } from "./budgetUtils.js";

const minutes = (hhmm) => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm || "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/**
 * What is happening on the wedding day: ids of the items running at `now`, and
 * of the next ones to start. An item with no length runs until the next start.
 * Empty on any other day.
 */
export function runsheetNow(items, weddingDate, now = new Date()) {
  const none = { now: [], next: [] };
  if (!weddingDate || localDateISO(now) !== weddingDate) return none;
  const at = now.getHours() * 60 + now.getMinutes();
  const timed = items
    .map((item) => ({ id: item.id, start: minutes(item.startTime), length: item.durationMin }))
    .filter((t) => t.start !== null);
  const startsAfter = (start) => Math.min(...timed.map((t) => t.start).filter((s) => s > start));
  const running = timed.filter((t) => t.start <= at && at < (t.length ? t.start + t.length : startsAfter(t.start)));
  const nextStart = startsAfter(at);
  return { now: running.map((t) => t.id), next: timed.filter((t) => t.start === nextStart).map((t) => t.id) };
}
