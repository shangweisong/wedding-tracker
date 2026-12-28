import { describe, it, expect, vi } from "vitest";
import { sanitizeWishesSummary, summarizeWishesWithAi } from "./wishesAiProvider.js";

describe("sanitizeWishesSummary", () => {
  it("normalizes headline, vibe, and up to 3 trimmed themes", () => {
    const out = sanitizeWishesSummary({
      headline: "  The Power Couple  ",
      vibe: "Warm, playful, and deeply loved.",
      themes: ["Endless laughter", "Food & travel", "Forever together", "Extra fourth"],
    });
    expect(out).toEqual({
      headline: "The Power Couple",
      vibe: "Warm, playful, and deeply loved.",
      themes: ["Endless laughter", "Food & travel", "Forever together"],
    });
  });

  it("returns null when required fields are missing", () => {
    expect(sanitizeWishesSummary({ headline: "", vibe: "Nice", themes: ["A"] })).toBeNull();
    expect(sanitizeWishesSummary(null)).toBeNull();
  });
});

describe("summarizeWishesWithAi", () => {
  it("parses JSON response from anthropic provider", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        content: [
          {
            type: "text",
            text: '```json\n{"headline":"Heartfelt & Hilarious","vibe":"Everyone adores your warmth.","themes":["Love","Laughter","Food"]}\n```',
          },
        ],
      }),
    }));
    const res = await summarizeWishesWithAi({
      wishes: ["Wishing you joy!", "Can't wait for the banquet!"],
      coupleNames: "Mei & Wei",
      provider: "anthropic",
      apiKey: "sk-test",
      fetchImpl,
    });
    expect(res.headline).toBe("Heartfelt & Hilarious");
    expect(res.themes).toEqual(["Love", "Laughter", "Food"]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("throws when upstream returns non-OK status", async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 500 }));
    await expect(
      summarizeWishesWithAi({
        wishes: ["Congrats!"],
        provider: "openai",
        apiKey: "sk-test",
        fetchImpl,
      })
    ).rejects.toThrow(/openai/);
  });
});
