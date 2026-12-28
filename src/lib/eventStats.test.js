import { describe, it, expect } from "vitest";
import { aggregateEventStats } from "./eventStats.js";

const rom = { id: "rom", name: "ROM" };
const lunch = { id: "lunch", name: "Lunch" };
const a = (ev, status, meal = "", asked = true) => ({ ev, status, meal, asked });
const answers = (...lists) => new Map(lists.map((l, i) => [i, l]));

describe("aggregateEventStats", () => {
  it("counts every person's answer per event, in event order", () => {
    const out = aggregateEventStats([rom, lunch], answers(
      [a(rom, "confirmed"), a(lunch, "confirmed", "Halal")],
      [a(rom, "declined"), a(lunch, "confirmed", " ")],
      [a(rom, "pending"), a(lunch, "pending", "Normal")],
    ));
    expect(out).toEqual([
      { eventId: "rom", name: "ROM", confirmed: 1, declined: 1, pending: 1, mealCounts: {}, mealsNotSet: 1 },
      { eventId: "lunch", name: "Lunch", confirmed: 2, declined: 0, pending: 1, mealCounts: { Halal: 1 }, mealsNotSet: 1 },
    ]);
  });
  it("leaves out people who aren't asked about the event, and events not listed", () => {
    const [s] = aggregateEventStats([rom], answers([a(rom, "pending", "", false), a(lunch, "confirmed")]));
    expect(s).toMatchObject({ confirmed: 0, declined: 0, pending: 0 });
  });
  it("returns zeroed stats with no guests or events", () => {
    expect(aggregateEventStats([rom], new Map())[0]).toMatchObject({ confirmed: 0, declined: 0, pending: 0 });
    expect(aggregateEventStats(undefined, undefined)).toEqual([]);
  });
});
