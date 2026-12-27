// Optional AI "Couple Vibe / Summary" endpoint for Well Wishes Wrapped (#121).
// Triggered once in WishesWrappedTab by a signed-in couple/helper account and
// stored in the presentation session — never called live on D-Day.
import { summarizeWishesWithAi } from "./_lib/wishesAiProvider.js";
import { authorizedHelperEmail, makeRateLimiter } from "./_lib/requireCoupleAuth.js";

const rateLimited = makeRateLimiter({ windowMs: 60_000, max: 5 });

function providerKey(provider) {
  return {
    anthropic: process.env.ANTHROPIC_API_KEY,
    openai: process.env.OPENAI_API_KEY,
    nvidia: process.env.NVIDIA_API_KEY,
  }[provider];
}

function resolveModel(provider) {
  if (provider === "nvidia" && process.env.NVIDIA_MODEL) return process.env.NVIDIA_MODEL;
  return process.env.THEME_AI_MODEL || undefined;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();

  const callerEmail = await authorizedHelperEmail(req);
  if (!callerEmail) return res.status(401).json({ error: "unauthorized" });
  if (rateLimited(callerEmail)) {
    return res.status(429).json({ error: "too many requests — please wait a minute and try again" });
  }

  const provider = (process.env.THEME_AI_PROVIDER || "anthropic").toLowerCase();
  const apiKey = providerKey(provider);
  if (!apiKey) {
    return res.status(501).json({ error: `AI summary not configured for provider "${provider}"` });
  }

  const { wishes, coupleNames } = req.body ?? {};
  if (!Array.isArray(wishes) || wishes.length === 0) {
    return res.status(400).json({ error: "expected { wishes: string[] }" });
  }

  try {
    const summary = await summarizeWishesWithAi({
      wishes,
      coupleNames,
      provider,
      apiKey,
      model: resolveModel(provider),
    });
    return res.status(200).json({ summary });
  } catch (err) {
    console.error("[summarize-wishes] error:", err?.message || err);
    return res.status(502).json({ error: "AI summary failed — please try again" });
  }
}
