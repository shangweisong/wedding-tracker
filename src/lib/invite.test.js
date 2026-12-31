import { describe, it, expect } from "vitest";
import {
  buildWeddingSiteLink,
  publishedWeddingPath,
  sheetLeadCode,
  formatInviteDate,
  inviteContent,
  inviteProblems,
  fitFontSize,
  wrapText,
  withLangParam,
  inviteFilename,
  hasInviteLocaleContent,
  hasInviteLocaleVenue,
  getInviteLocaleNames,
  INVITE_FONT_STYLES,
  resolveInviteFontStyle,
} from "./invite.js";

const ORIGIN = "https://example.com";
const wedding = {
  bride_name: "Siew Yong", groom_name: "Wei Ming", name_order: "groom_first",
  wedding_date: "2026-12-12", venue_name: " The Grand Ballroom ", venue_address: "123 Wedding Ave",
  ceremony_time: "14:00", slug: "us", is_published: true,
};
const measure = (text, size = 1) => text.length * size;

describe("buildWeddingSiteLink", () => {
  it("builds the wedding page URL and encodes the slug", () => {
    expect(buildWeddingSiteLink(ORIGIN, "a b")).toBe("https://example.com/wedding/a%20b");
  });
  it("returns an empty string without a slug", () => {
    expect(buildWeddingSiteLink(ORIGIN, "  ")).toBe("");
    expect(buildWeddingSiteLink(ORIGIN, null)).toBe("");
  });
});

describe("sheetLeadCode", () => {
  it("opens the wedding site when the page has a URL", () => {
    expect(sheetLeadCode(ORIGIN, wedding)).toEqual({ label: "Wedding Site", url: "https://example.com/wedding/us" });
  });
  it("falls back to an accurately labelled RSVP form link", () => {
    expect(sheetLeadCode(ORIGIN, null)).toEqual({ label: "RSVP here", url: "https://example.com/rsvp" });
  });
});

describe("formatInviteDate", () => {
  it("keeps the calendar day in any timezone", () => {
    expect(formatInviteDate("2026-12-12")).toBe("Saturday, 12 December 2026");
  });
  it("formats dates in localized scripts", () => {
    expect(formatInviteDate("2026-12-12", "zh-CN")).toBe("2026年12月12日 星期六");
    expect(formatInviteDate("2026-12-12", "zh-TW")).toBe("2026年12月12日 星期六");
    expect(formatInviteDate("2026-12-12", "ms")).toContain("2026");
  });
  it("is blank for missing or malformed dates", () => {
    expect(formatInviteDate("")).toBe("");
    expect(formatInviteDate(undefined)).toBe("");
    expect(formatInviteDate("soon")).toBe("");
    expect(formatInviteDate("2026-02-31")).toBe("");
  });
});

describe("inviteContent", () => {
  it("gives a general invite only the wedding site code", () => {
    const c = inviteContent({ wedding, guest: null, origin: ORIGIN });
    expect(c.names).toEqual(["Wei Ming", "Siew Yong"]);
    expect(c.greeting).toBe("Dear family and friends,");
    expect(c.venue).toBe("The Grand Ballroom");
    expect(c.codes).toEqual([{ label: "Wedding Site", url: "https://example.com/wedding/us" }]);
  });
  it("adds the guest's own RSVP code to a specialized invite", () => {
    const c = inviteContent({ wedding, guest: { name: "Aunt Mei", rsvp_token: "tok" }, origin: ORIGIN });
    expect(c.greeting).toBe("Dear Aunt Mei,");
    expect(c.codes).toEqual([
      { label: "Wedding Site", url: "https://example.com/wedding/us" },
      { label: "RSVP here", url: "https://example.com/rsvp?token=tok" },
    ]);
  });
  it("never presents the generic RSVP link as a personal one", () => {
    const c = inviteContent({ wedding, guest: { name: "Aunt Mei" }, origin: ORIGIN });
    expect(c.codes.map((x) => x.label)).toEqual(["Wedding Site"]);
  });
  it("gives the meal time as lunch or dinner, when one is set", () => {
    const meal = (dinner_time) => inviteContent({ wedding: { ...wedding, dinner_time }, guest: null, origin: ORIGIN }).meal;
    expect(meal("12:00:00")).toBe("Lunch at 12:00 PM");
    expect(meal("10:30")).toBe("Brunch at 10:30 AM");
    expect(meal("18:30")).toBe("Dinner at 6:30 PM");
    expect(meal(null)).toBe("");
  });
  it("does not leak the times of events a guest may not be invited to", () => {
    expect(JSON.stringify(inviteContent({ wedding, guest: null, origin: ORIGIN }))).not.toContain("14:00");
  });
});

describe("multilingual and bilingual invites", () => {
  const translatedWedding = {
    ...wedding,
    dinner_time: "18:30",
    enable_open_rsvp: true,
    rsvp_pin: "8888",
    content_translations: {
      "zh-CN": {
        bride_name: "秀蓉",
        groom_name: "伟明",
        venue_name: "大宴会厅",
      },
    },
  };

  it("localizes static copy, couple names, venue, meal, PINs, and appends ?lang= to QR URLs for zh-CN", () => {
    const c = inviteContent({
      wedding: translatedWedding,
      guest: { name: "陈阿姨", rsvp_token: "tok" },
      origin: ORIGIN,
      locale: "zh-CN",
    });
    expect(c.eyebrow).toBe("双方家长敬邀");
    expect(c.names).toEqual(["伟明", "秀蓉"]);
    expect(c.greeting).toBe("亲爱的 陈阿姨：");
    expect(c.inviteLine).toBe("诚挚邀请您出席我们的婚礼");
    expect(c.date).toBe("2026年12月12日 星期六");
    expect(c.meal).toBe("晚宴 · 18:30");
    expect(c.venue).toBe("大宴会厅");
    // Un-translated address falls back cleanly to English
    expect(c.address).toBe("123 Wedding Ave");
    expect(c.codes).toEqual([
      { label: "婚礼网站", url: "https://example.com/wedding/us?lang=zh-CN" },
      { label: "扫码回复", url: "https://example.com/rsvp?token=tok&lang=zh-CN" },
    ]);
    expect(c.pins).toEqual([{ label: "回复密码", value: "8888" }]);
  });

  it("builds a bilingual English + Chinese invite with secondary lines and bilingual QR labels", () => {
    const c = inviteContent({
      wedding: translatedWedding,
      guest: null,
      origin: ORIGIN,
      locale: "zh-CN",
      bilingual: true,
    });
    expect(c.bilingual).toBe(true);
    expect(c.eyebrow).toBe("TOGETHER WITH THEIR FAMILIES");
    expect(c.names).toEqual(["Wei Ming", "Siew Yong"]);
    expect(c.secondary).toEqual({
      locale: "zh-CN",
      eyebrow: "双方家长敬邀",
      names: ["伟明", "秀蓉"],
      greeting: "亲爱的亲朋好友：",
      inviteLine: "诚挚邀请您出席我们的婚礼",
      date: "2026年12月12日 星期六",
      meal: "晚宴 · 18:30",
      venue: "大宴会厅",
      address: "", // same as English so omitted from secondary to avoid duplication
    });
    expect(c.codes).toEqual([
      { label: "Wedding Site · 婚礼网站", url: "https://example.com/wedding/us?lang=zh-CN" },
    ]);
    expect(c.pins).toEqual([{ label: "RSVP PIN · 回复密码", value: "8888" }]);
  });

  it("omits secondary couple names and venue in bilingual mode when no translation is entered", () => {
    const c = inviteContent({ wedding, guest: null, origin: ORIGIN, locale: "zh-TW", bilingual: true });
    expect(c.secondary.names).toBeNull();
    expect(c.secondary.venue).toBe("");
    expect(c.secondary.eyebrow).toBe("雙方家長敬邀");
  });

  it("formats lang query params, filenames, and manual translation detection", () => {
    expect(withLangParam("https://example.com/wedding/us", "en")).toBe("https://example.com/wedding/us");
    expect(withLangParam("https://example.com/wedding/us", "zh-CN")).toBe("https://example.com/wedding/us?lang=zh-CN");
    expect(withLangParam("https://example.com/rsvp?token=abc", "zh-TW")).toBe("https://example.com/rsvp?token=abc&lang=zh-TW");

    expect(inviteFilename("invite-amy.png", "en")).toBe("invite-amy.png");
    expect(inviteFilename("invite-amy.png", "zh-CN")).toBe("invite-amy-zh-CN.png");
    expect(inviteFilename("invite-amy.png", "en+zh-CN")).toBe("invite-amy-en-zh-CN.png");

    expect(hasInviteLocaleContent(wedding, "en")).toBe(true);
    expect(hasInviteLocaleContent(wedding, "zh-CN")).toBe(false);
    expect(hasInviteLocaleContent(translatedWedding, "zh-CN")).toBe(true);
    expect(hasInviteLocaleVenue(wedding, "zh-CN")).toBe(false);
    expect(hasInviteLocaleVenue(translatedWedding, "zh-CN")).toBe(true);
  });

  it("falls back between zh-CN and zh-TW when only one Chinese locale has translated names", () => {
    const onlyTw = {
      ...wedding,
      content_translations: {
        "zh-TW": { bride_name: "秀蓉", groom_name: "偉明", venue_name: "大宴會廳" },
      },
    };
    expect(getInviteLocaleNames(onlyTw, "zh-CN")).toEqual({
      bride_name: "秀蓉",
      groom_name: "偉明",
      fromSibling: true,
    });
    expect(getInviteLocaleNames(onlyTw, "zh-TW")).toEqual({
      bride_name: "秀蓉",
      groom_name: "偉明",
      fromSibling: false,
    });
    const cnInvite = inviteContent({ wedding: onlyTw, guest: null, origin: ORIGIN, locale: "zh-CN" });
    expect(cnInvite.names).toEqual(["偉明", "秀蓉"]);
    expect(cnInvite.venue).toBe("大宴會廳");

    const bilingual = inviteContent({ wedding: onlyTw, guest: null, origin: ORIGIN, locale: "zh-CN", bilingual: true });
    expect(bilingual.names).toEqual(["Wei Ming", "Siew Yong"]);
    expect(bilingual.secondary.names).toEqual(["偉明", "秀蓉"]);
  });

  it("applies live inline nameOverrides and falls back to English when cleared", () => {
    const overridden = inviteContent({
      wedding,
      guest: null,
      origin: ORIGIN,
      locale: "zh-CN",
      nameOverrides: { bride_name: "陈秀蓉", groom_name: "林伟明" },
    });
    expect(overridden.names).toEqual(["林伟明", "陈秀蓉"]);

    const bilingual = inviteContent({
      wedding,
      guest: null,
      origin: ORIGIN,
      locale: "zh-CN",
      bilingual: true,
      nameOverrides: { bride_name: "陈秀蓉", groom_name: "林伟明" },
    });
    expect(bilingual.names).toEqual(["Wei Ming", "Siew Yong"]);
    expect(bilingual.secondary.names).toEqual(["林伟明", "陈秀蓉"]);

    const cleared = inviteContent({
      wedding: translatedWedding,
      guest: null,
      origin: ORIGIN,
      locale: "zh-CN",
      nameOverrides: { bride_name: "", groom_name: "" },
    });
    expect(cleared.names).toEqual(["Wei Ming", "Siew Yong"]);
  });

  it("exposes all 6 invite font styles and resolves unknown ids to classic", () => {
    expect(INVITE_FONT_STYLES.map((f) => f.id)).toEqual([
      "classic",
      "calligraphy",
      "kaiti",
      "formal-kai",
      "editorial",
      "minimal",
    ]);
    expect(resolveInviteFontStyle("calligraphy").id).toBe("calligraphy");
    expect(resolveInviteFontStyle("unknown").id).toBe("classic");
  });
});

describe("invite PINs", () => {
  const pinned = {
    ...wedding, enable_open_rsvp: true, rsvp_pin: " LOVE26 ", enable_photowall: true, photowall_pin: "SNAP",
  };
  const pins = (w, opts) => inviteContent({ wedding: w, guest: null, origin: ORIGIN, ...opts }).pins;

  it("includes both PINs on general and specialized invites", () => {
    const both = [{ label: "RSVP PIN", value: "LOVE26" }, { label: "Photowall PIN", value: "SNAP" }];
    expect(pins(pinned)).toEqual(both);
    expect(pins(pinned, { guest: { name: "Aunt Mei", rsvp_token: "tok" } })).toEqual(both);
  });
  it("leaves out the PIN of a feature that is off", () => {
    expect(pins({ ...pinned, enable_open_rsvp: false }).map((p) => p.label)).toEqual(["Photowall PIN"]);
    expect(pins({ ...pinned, enable_photowall: false }).map((p) => p.label)).toEqual(["RSVP PIN"]);
    expect(pins(pinned, { photowallAvailable: false }).map((p) => p.label)).toEqual(["RSVP PIN"]);
    expect(pins(wedding)).toEqual([]);
  });
  it("warns when a feature is on but its PIN can't be read", () => {
    const missing = { ...pinned, rsvp_pin: undefined, photowall_pin: "" };
    expect(pins(missing)).toEqual([]);
    expect(inviteProblems(missing).warnings).toHaveLength(2);
    expect(inviteProblems(missing, { photowallAvailable: false }).warnings).toHaveLength(1);
    expect(inviteProblems(pinned).warnings).toEqual([]);
  });
});

describe("inviteProblems", () => {
  it("passes a complete wedding", () => {
    expect(inviteProblems(wedding)).toEqual({ blocking: [], warnings: [] });
  });
  it("blocks without names or a page URL", () => {
    expect(inviteProblems(null).blocking).toHaveLength(2);
    expect(inviteProblems({ ...wedding, slug: "" }).blocking).toHaveLength(1);
    expect(inviteProblems({ ...wedding, groom_name: "" }).blocking).toHaveLength(1);
  });
  it("warns about an unpublished page and missing details", () => {
    const { blocking, warnings } = inviteProblems({ ...wedding, is_published: false, wedding_date: null, venue_name: "" });
    expect(blocking).toEqual([]);
    expect(warnings).toHaveLength(3);
  });
});

describe("text fitting", () => {
  it("shrinks only as far as needed, and stops at the minimum", () => {
    expect(fitFontSize("abcde", { max: 10, min: 4, width: 100, measure })).toBe(10);
    expect(fitFontSize("abcde", { max: 10, min: 4, width: 30, measure })).toBe(6);
    expect(fitFontSize("abcde", { max: 10, min: 4, width: 5, measure })).toBe(4);
  });
  it("wraps on words", () => {
    expect(wrapText("one two three", { width: 7, maxLines: 3, measure })).toEqual(["one two", "three"]);
  });
  it("breaks text that has no spaces", () => {
    expect(wrapText("新加坡大酒店", { width: 4, maxLines: 3, measure })).toEqual(["新加坡大", "酒店"]);
  });
  it("marks text cut at the line limit", () => {
    expect(wrapText("one two three four", { width: 7, maxLines: 1, measure })).toEqual(["one tw…"]);
  });
  it("returns no lines for blank text", () => {
    expect(wrapText("", { width: 7, maxLines: 2, measure })).toEqual([]);
  });
});

describe("publishedWeddingPath", () => {
  it("links to the wedding page once it is published", () => {
    expect(publishedWeddingPath({ slug: "ann-and-ben", is_published: true })).toBe("/wedding/ann-and-ben");
  });
  it("gives no link for a draft page, a missing URL or no wedding", () => {
    expect(publishedWeddingPath({ slug: "ann-and-ben", is_published: false })).toBe("");
    expect(publishedWeddingPath({ slug: " ", is_published: true })).toBe("");
    expect(publishedWeddingPath(null)).toBe("");
  });
});

describe("English venue on translated invites", () => {
  const wedding = {
    bride_name: "Ana", groom_name: "Ben", slug: "a-b", venue_name: "The Grand Ballroom", venue_address: "123 Wedding Ave",
    content_translations: { "zh-CN": { bride_name: "安", groom_name: "本", venue_name: "大宴会厅", venue_address: "婚礼路123号" } },
  };
  const content = (extra) => inviteContent({ wedding, origin: "https://x.test", locale: "zh-CN", englishVenue: true, ...extra });

  it("keeps everything else translated", () => {
    expect(content()).toMatchObject({ names: ["安", "本"], venue: "The Grand Ballroom", address: "123 Wedding Ave" });
  });

  it("drops the translated repeat from a bilingual invite", () => {
    expect(content({ bilingual: true }).secondary).toMatchObject({ venue: "", address: "" });
  });

  it("keeps the translation where there is no English to show", () => {
    expect(content({ wedding: { ...wedding, venue_address: "" } })).toMatchObject({ venue: "The Grand Ballroom", address: "婚礼路123号" });
  });
});
