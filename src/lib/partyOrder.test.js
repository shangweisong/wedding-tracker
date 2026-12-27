import { describe, it, expect } from "vitest";
import { byParty } from "./partyOrder.js";

const g = (id, name, primary_guest_id = null) => ({ id, name, primary_guest_id });
const ben = g(1, "Ben");
const amy = g(2, "Amy");
const zoe = g(3, "Zoe", 2);
const carl = g(4, "Carl", 2);
const adam = g(5, "Adam", 1);
const all = [zoe, ben, adam, carl, amy];
const names = (rows, guests = all) => [...rows].sort(byParty(guests)).map((x) => x.name);

describe("byParty", () => {
  it("lists additional guests by name directly under their main guest", () => {
    expect(names(all)).toEqual(["Amy", "Carl", "Zoe", "Ben", "Adam"]);
  });

  it("keeps a party together in its place when a filter hides the main guest", () => {
    expect(names([zoe, ben, carl])).toEqual(["Carl", "Zoe", "Ben"]);
  });

  it("doesn't mix the parties of two guests with the same name", () => {
    const rows = [g(1, "Tan"), g(2, "Tan"), g(3, "Bo", 2), g(4, "Al", 1), g(5, "Cy", 1)];
    expect([...rows].sort(byParty(rows)).map((x) => x.id)).toEqual([1, 4, 5, 2, 3]);
  });

  it("sorts a guest whose main guest is missing by their own name", () => {
    const rows = [g(1, "Cat"), g(2, "Bob", 99), g(3, "Al")];
    expect(names(rows, rows)).toEqual(["Al", "Bob", "Cat"]);
  });
});
