import { describe, it, expect, vi, afterEach } from "vitest";

const state = vi.hoisted(() => ({ email: "couple@wedding.local", summary: null }));

vi.mock("./_lib/requireCoupleAuth.js", async (orig) => {
  const actual = await orig();
  return {
    ...actual,
    authorizedHelperEmail: async () => state.email,
  };
});

vi.mock("./_lib/wishesAiProvider.js", () => ({
  summarizeWishesWithAi: async () => state.summary,
}));

import handler from "./summarize-wishes.js";

function mockRes() {
  const res = { statusCode: 0, body: null };
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (b) => { res.body = b; return res; };
  res.end = () => res;
  return res;
}

describe("api/summarize-wishes", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    state.email = "couple@wedding.local";
    state.summary = null;
  });

  it("rejects unauthenticated callers with 401", async () => {
    state.email = null;
    const res = mockRes();
    await handler({ method: "POST", body: { wishes: ["Congrats!"] } }, res);
    expect(res.statusCode).toBe(401);
  });

  it("returns 501 when no provider key is configured", async () => {
    vi.stubEnv("THEME_AI_PROVIDER", "anthropic");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const res = mockRes();
    await handler({ method: "POST", body: { wishes: ["Congrats!"] } }, res);
    expect(res.statusCode).toBe(501);
  });

  it("returns 200 with summary when authenticated and configured", async () => {
    vi.stubEnv("THEME_AI_PROVIDER", "anthropic");
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    state.summary = { headline: "Joyful Pair", vibe: "Pure joy", themes: ["Love", "Food", "Fun"] };
    const res = mockRes();
    await handler({ method: "POST", body: { wishes: ["Congrats!"], coupleNames: "Mei & Wei" } }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ summary: state.summary });
  });
});
