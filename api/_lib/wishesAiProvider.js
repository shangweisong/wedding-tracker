// LLM summary generator for Well Wishes Wrapped (#121).
// Reuses the same multi-provider env vars as api/_lib/themeProvider.js
// (THEME_AI_PROVIDER: anthropic | openai | nvidia) so couples need no extra key.

const ENDPOINTS = {
  anthropic: "https://api.anthropic.com/v1/messages",
  openai: "https://api.openai.com/v1/chat/completions",
  nvidia: "https://integrate.api.nvidia.com/v1/chat/completions",
};

const DEFAULT_MODELS = {
  anthropic: "claude-sonnet-5",
  openai: "gpt-4o",
  nvidia: "meta/llama-3.2-90b-vision-instruct",
};

const MAX_TOKENS = 400;
const TIMEOUT_MS = 25_000;
const MAX_WISHES = 120;
const MAX_WISH_CHARS = 300;

function cleanText(val, max) {
  if (typeof val !== "string") return "";
  return val.replace(/\s+/g, " ").trim().slice(0, max);
}

export function sanitizeWishesSummary(raw) {
  if (!raw || typeof raw !== "object") return null;
  const headline = cleanText(raw.headline, 80);
  const vibe = cleanText(raw.vibe, 260);
  const themes = Array.isArray(raw.themes)
    ? raw.themes.map((t) => cleanText(t, 40)).filter(Boolean).slice(0, 3)
    : [];
  if (!headline || !vibe) return null;
  return { headline, vibe, themes };
}

function extractText(provider, data) {
  if (provider === "anthropic") {
    const part = Array.isArray(data?.content)
      ? data.content.find((c) => c?.type === "text") || data.content[0]
      : null;
    return part?.text;
  }
  return data?.choices?.[0]?.message?.content;
}

function extractJson(text) {
  if (typeof text !== "string") throw new Error("no text in model response");
  let s = text.trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const brace = s.match(/\{[\s\S]*\}/);
  if (brace) s = brace[0];
  return JSON.parse(s);
}

async function withTimeout(fetchImpl, url, init) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function summarizeWishesWithAi({
  wishes,
  coupleNames = "the couple",
  provider,
  apiKey,
  model,
  fetchImpl = fetch,
}) {
  if (!Array.isArray(wishes) || wishes.length === 0) throw new Error("no wishes provided");
  if (!ENDPOINTS[provider]) throw new Error(`unknown provider: ${provider}`);
  if (!apiKey) throw new Error("missing api key");

  const sample = wishes
    .map((w) => cleanText(w, MAX_WISH_CHARS))
    .filter(Boolean)
    .slice(0, MAX_WISHES);
  if (!sample.length) throw new Error("no non-empty wishes");

  const prompt =
    `You are writing a warm, witty Spotify-Wrapped-style summary slide for a wedding banquet projector for ${cleanText(coupleNames, 80)}. ` +
    "Read the guest well-wishes below and respond with ONLY a JSON object (no prose, no markdown) with keys: " +
    '"headline" (a catchy 3-6 word couple archetype or vibe title), ' +
    '"vibe" (2 warm, playful sentences capturing what guests really think of the couple, max 240 chars), and ' +
    '"themes" (an array of exactly 3 short recurring themes, 2-4 words each). ' +
    "Keep it family-friendly and celebratory.\n\nGuest wishes:\n" +
    sample.map((w, i) => `${i + 1}. ${w}`).join("\n");

  const resolvedModel = model || DEFAULT_MODELS[provider];
  const isAnthropic = provider === "anthropic";
  const url = ENDPOINTS[provider];
  const init = isAnthropic
    ? {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: resolvedModel,
          max_tokens: MAX_TOKENS,
          messages: [{ role: "user", content: prompt }],
        }),
      }
    : {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: resolvedModel,
          max_tokens: MAX_TOKENS,
          temperature: 0.5,
          messages: [{ role: "user", content: prompt }],
        }),
      };

  const resp = await withTimeout(fetchImpl, url, init);
  if (!resp.ok) {
    throw new Error(`wishes AI provider ${provider} (${resolvedModel}) responded ${resp.status}`);
  }
  const data = await resp.json();
  const summary = sanitizeWishesSummary(extractJson(extractText(provider, data)));
  if (!summary) throw new Error("model returned an incomplete summary");
  return summary;
}
