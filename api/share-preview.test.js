import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({ wedding: null, error: null }));

vi.mock("./_lib/supabaseAdmin.js", () => ({
  supabaseAdmin: () => {
    const q = { maybeSingle: async () => ({ data: state.wedding, error: state.error }) };
    for (const m of ["from", "select", "limit"]) q[m] = () => q;
    return q;
  },
}));

import handler from "./share-preview.js";

async function get() {
  const out = {};
  const res = {
    setHeader: () => res,
    status: (code) => { out.code = code; return res; },
    send: (body) => { out.body = body; return res; },
    end: () => res,
  };
  await handler({ method: "GET", query: {} }, res);
  return out;
}

describe("share preview", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    state.error = null;
    state.wedding = {
      bride_name: "Mei", groom_name: 'Wei "W" <b>', name_order: "bride_first", wedding_date: "2027-12-12",
      venue_name: "Hall", hero_image_url: "https://img.example/a.jpg", is_published: true,
    };
  });

  it("shows the couple, date, venue and photo, escaped", async () => {
    const { code, body } = await get();
    expect(code).toBe(200);
    expect(body).toContain('property="og:title" content="Mei &amp; Wei &quot;W&quot; &lt;b&gt; · You&#39;re invited"');
    expect(body).toContain("Sunday, 12 December 2027 · Hall");
    expect(body).toContain('property="og:image" content="https://img.example/a.jpg"');
  });

  it("leaves the photo out until the page is published", async () => {
    state.wedding.is_published = false;
    expect((await get()).body).not.toContain("og:image");
  });

  it("still answers when the wedding can't be read", async () => {
    state.wedding = null;
    state.error = { message: "down" };
    const { code, body } = await get();
    expect(code).toBe(200);
    expect(body).toContain('content="You&#39;re invited"');
  });
});

describe("who gets it", () => {
  const { rewrites } = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  const rules = rewrites.filter((r) => r.destination === "/api/share-preview");
  // Vercel matches the whole header value.
  const matches = (ua) => rules.every((r) => new RegExp(`^${r.has[0].value}$`).test(ua));

  it("covers both guest links, ahead of the app", () => {
    expect(rules.map((r) => r.source)).toEqual(["/wedding/:slug", "/rsvp"]);
    expect(rewrites.at(-1).destination).toBe("/index.html");
  });

  it("is link-preview fetchers, never a guest's browser", () => {
    for (const ua of [
      "WhatsApp/2.23.20.0", "TelegramBot (like TwitterBot)",
      "Mozilla/5.0 (Macintosh) AppleWebKit/601.2.4 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0",
    ]) expect(matches(ua)).toBe(true);
    for (const ua of [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
      // in-app browsers: Facebook, LINE, WeChat
      "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 [FBAN/FBIOS;FBAV/440.0]",
      "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 Safari Line/13.0.0",
      "Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36 MicroMessenger/8.0",
    ]) expect(matches(ua)).toBe(false);
  });
});
