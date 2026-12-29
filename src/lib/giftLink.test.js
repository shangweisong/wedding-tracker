import { describe, it, expect } from "vitest";
import { showsGiftLink } from "./giftLink.js";

const on = { VITE_PAYNOW_MOBILE: "+65 9876 5432" };

describe("showsGiftLink", () => {
  it("needs a real PayNow number", () => {
    expect(showsGiftLink(on)).toBe(true);
    expect(showsGiftLink({})).toBe(false);
    expect(showsGiftLink({ VITE_PAYNOW_MOBILE: "+6591234567" })).toBe(false);
  });

  it("can be turned off, alone or with ang-bao", () => {
    expect(showsGiftLink({ ...on, VITE_SHOW_GIFT_LINK: "false" })).toBe(false);
    expect(showsGiftLink({ ...on, VITE_ENABLE_ANGBAO: "false" })).toBe(false);
  });
});
