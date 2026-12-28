import { supabaseAdmin } from "./_lib/supabaseAdmin.js";
import { escapeHtml } from "./_lib/escapeHtml.js";
import { coupleName } from "../src/lib/coupleName.js";
import { formatInviteDate } from "../src/lib/invite.js";

// What WhatsApp, iMessage, Telegram and the like show under a shared wedding or RSVP
// link. They don't run the app's JavaScript, so vercel.json sends them (and only them)
// here. Public: the names, date and venue are what get_wedding_config gives any visitor.
export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") return res.status(405).end();

  let wedding = null;
  try {
    const { data, error } = await supabaseAdmin()
      .from("weddings")
      .select("bride_name, groom_name, name_order, wedding_date, venue_name, hero_image_url, is_published")
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    wedding = data;
  } catch (err) {
    // A plain preview is better than none.
    console.error("[share-preview] wedding lookup failed:", err?.message || err);
  }

  const couple = coupleName(wedding);
  const title = couple ? `${couple} · You're invited` : "You're invited";
  const description = [formatInviteDate(wedding?.wedding_date), wedding?.venue_name].filter(Boolean).join(" · ")
    || "Wedding details and RSVP";
  const photo = wedding?.is_published && /^https:\/\//.test(wedding.hero_image_url || "") ? wedding.hero_image_url : "";

  const tags = [
    ["og:type", "website"], ["og:title", title], ["og:description", description],
    photo && ["og:image", photo],
  ].filter(Boolean).map(([k, v]) => `<meta property="${k}" content="${escapeHtml(v)}">`);

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta name="twitter:card" content="${photo ? "summary_large_image" : "summary"}">
${tags.join("\n")}
</head><body><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></body></html>`);
}
