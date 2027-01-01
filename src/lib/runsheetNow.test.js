import { describe, it, expect } from "vitest";
import { runsheetNow } from "./runsheetNow.js";

const items = [
  { id: "arrive", startTime: "18:00", durationMin: 60 },
  { id: "march", startTime: "19:00", durationMin: null },
  { id: "dinner", startTime: "19:30", durationMin: 120 },
  { id: "photos", startTime: "19:30", durationMin: 15 },
  { id: "someday", startTime: "", durationMin: 30 },
];
const at = (time) => runsheetNow(items, "2027-06-12", new Date(`2027-06-12T${time}:00`));

describe("runsheetNow", () => {
  it("finds what is running and what starts next", () => {
    expect(at("18:45")).toEqual({ now: ["arrive"], next: ["march"] });
    expect(at("19:35")).toEqual({ now: ["dinner", "photos"], next: [] });
  });

  it("runs an item with no length until the next one starts", () => {
    expect(at("19:00")).toEqual({ now: ["march"], next: ["dinner", "photos"] });
  });

  it("marks only what is next before the day starts, and nothing after it ends", () => {
    expect(at("09:00")).toEqual({ now: [], next: ["arrive"] });
    expect(at("22:00")).toEqual({ now: [], next: [] });
  });

  it("marks nothing on another day or with no date", () => {
    expect(runsheetNow(items, "2027-06-12", new Date("2027-06-11T18:45:00"))).toEqual({ now: [], next: [] });
    expect(runsheetNow(items, "", new Date("2027-06-12T18:45:00"))).toEqual({ now: [], next: [] });
  });
});
