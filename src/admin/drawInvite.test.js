// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { drawInvite, loadInviteFonts } from "./drawInvite.js";

let load;
const requested = () => load.mock.calls.map(([font]) => font).join(" | ");

beforeEach(() => {
  load = vi.fn().mockResolvedValue([]);
  Object.defineProperty(document, "fonts", { configurable: true, value: { load } });
  // happy-dom doesn't fetch stylesheets; answer for the network.
  vi.spyOn(document.head, "appendChild").mockImplementation((link) => {
    queueMicrotask(() => link.dispatchEvent(new Event("load")));
    return link;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  delete document.fonts;
});

describe("the word between the names", () => {
  // Records what is written; curves are only drawn for the flourishes.
  const draw = (content, fontStyle) => {
    const ctx = {
      measureText: (text) => ({ width: text.length * 10 }), fillText: vi.fn(), lineTo: vi.fn(),
      ...Object.fromEntries(["strokeText", "fillRect", "strokeRect", "beginPath", "moveTo", "stroke", "fill", "roundRect", "drawImage"].map((k) => [k, vi.fn()])),
    };
    drawInvite({ getContext: () => ctx }, { names: ["Ana", "Ben"], greeting: "Hi", codes: [], pins: [], ...content }, [], { fontStyle });
    return { texts: ctx.fillText.mock.calls.map(([text]) => text), flourishes: ctx.lineTo.mock.calls.length > 0 };
  };

  it.each([["zh-CN", "与"], ["zh-TW", "與"], ["en", "&"], ["ja", "&"]])("is flanked by flourishes in Formal Kai (%s: %s)", (locale, word) => {
    const { texts, flourishes } = draw({ locale }, "formal-kai");
    expect(texts).toContain(word);
    expect(flourishes).toBe(true);
  });

  it("uses & for the English names and 与 for the Chinese ones on a bilingual invite", () => {
    const { texts } = draw({ locale: "zh-CN", bilingual: true, secondary: { names: ["安", "本"] } }, "formal-kai");
    expect(texts).toContain("&");
    expect(texts).toContain("安 与 本");
  });

  it("stays a plain & in the other fonts", () => {
    const { texts, flourishes } = draw({ locale: "zh-CN" }, "kaiti");
    expect(texts).toContain("&");
    expect(flourishes).toBe(false);
  });
});

describe("invite fonts", () => {
  it("draws Kaiti with the edition that matches the script", async () => {
    await loadInviteFonts("zh-CN", "kaiti", "喜");
    expect(requested()).toContain("'LXGW WenKai'");
    expect(requested()).not.toContain("LXGW WenKai TC");
    load.mockClear();
    await loadInviteFonts("zh-TW", "kaiti", "喜");
    expect(requested()).toContain("'LXGW WenKai TC'");
  });

  it("asks for the card's own characters in Formal Kai", async () => {
    expect(await loadInviteFonts("zh-CN", "formal-kai", "喜")).toBeUndefined();
    const call = load.mock.calls.find(([font]) => font.includes("Zhuque Fangsong"));
    expect(call[1]).toContain("喜");
    // Backup for rarer characters the font lacks.
    expect(requested()).toContain("Noto Serif SC");
  });

  it("returns early with the rest pending when fonts are slow", async () => {
    vi.useFakeTimers();
    let arrive;
    load.mockReturnValue(new Promise((resolve) => { arrive = resolve; }));
    const result = loadInviteFonts("en", "classic");
    await vi.advanceTimersByTimeAsync(2600);
    const { late } = await result;
    arrive([]);
    expect(await late).toBe(true);
  });

  it("stops waiting for a font that never arrives", async () => {
    vi.useFakeTimers();
    load.mockReturnValue(new Promise(() => {}));
    const result = loadInviteFonts("en", "classic");
    await vi.advanceTimersByTimeAsync(2600);
    const { late } = await result;
    await vi.advanceTimersByTimeAsync(20000);
    expect(await late).toBe(false);
  });
});
