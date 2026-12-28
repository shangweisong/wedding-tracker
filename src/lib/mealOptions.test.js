import { describe, it, expect } from "vitest";
import { DEFAULT_MEALS, mealOptions } from "./mealOptions.js";

describe("mealOptions", () => {
  it("offers the defaults until the couple lists their own", () => {
    for (const text of [undefined, null, "", " , "]) expect(mealOptions(text)).toEqual(DEFAULT_MEALS);
  });
  it("reads the couple's list, tidied up", () => {
    expect(mealOptions(" Chicken, Fish ,chicken,, halal，素食")).toEqual(["Chicken", "Fish", "Halal", "素食"]);
  });
  it("keeps a saved choice that is no longer listed", () => {
    expect(mealOptions("Chicken", "Normal")).toEqual(["Chicken", "Normal"]);
    expect(mealOptions("Chicken", "Chicken")).toEqual(["Chicken"]);
  });
});
