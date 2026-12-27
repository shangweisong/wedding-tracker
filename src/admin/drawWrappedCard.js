// Client-side Canvas exporter for shareable Wishes Wrapped PNG cards (#122).
// Mirrors src/admin/drawInvite.js: zero external dependencies, supports
// 9:16 story (1080x1920) and 16:9 landscape (1920x1080) in all three themes.
import { fitFontSize, wrapText } from "../lib/invite.js";
import { coupleName } from "../lib/coupleName.js";

const SERIF = "'Cormorant Garamond', Georgia, serif";
const SANS = "'DM Sans', system-ui, sans-serif";

const PALETTES = {
  elegant: {
    bgStops: ["#1a1208", "#2b1d0d", "#1a1208"],
    text: "#e8d5a3",
    accent: "#c9a84c",
    muted: "rgba(232,213,163,0.62)",
    cardBg: "rgba(255,255,255,0.04)",
    border: "rgba(201,168,76,0.32)",
  },
  vibrant: {
    bgStops: ["#150025", "#4a0060", "#b5007f"],
    text: "#ffffff",
    accent: "#f9a8d4",
    muted: "rgba(255,255,255,0.7)",
    cardBg: "rgba(255,255,255,0.12)",
    border: "rgba(255,255,255,0.28)",
  },
  midnight: {
    bgStops: ["#06080f", "#0f172a", "#171429"],
    text: "#eef0f4",
    accent: "#f9a8b8",
    muted: "rgba(238,240,244,0.6)",
    cardBg: "rgba(255,255,255,0.05)",
    border: "rgba(249,168,184,0.28)",
  },
};

export async function loadWrappedCardFonts() {
  if (typeof document === "undefined" || !document.fonts?.load) return;
  await Promise.allSettled(
    [
      `500 96px ${SERIF}`,
      `italic 400 54px ${SERIF}`,
      `400 32px ${SANS}`,
      `600 32px ${SANS}`,
      `700 72px ${SANS}`,
    ].map((f) => document.fonts.load(f)),
  );
}

export function drawWrappedCard(canvas, { wrapped, wedding, theme = "elegant", aiSummary = null, format = "story" }) {
  const isStory = format === "story";
  const W = isStory ? 1080 : 1920;
  const H = isStory ? 1920 : 1080;
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext("2d");
  const pal = PALETTES[theme] || PALETTES.elegant;
  const cx = W / 2;

  // Gradient background
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, pal.bgStops[0]);
  grad.addColorStop(0.5, pal.bgStops[1]);
  grad.addColorStop(1, pal.bgStops[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle decorative frame
  ctx.strokeStyle = pal.border;
  ctx.lineWidth = 2;
  ctx.strokeRect(42, 42, W - 84, H - 84);

  const measure = (font) => (text, size) => {
    ctx.font = font(size);
    return ctx.measureText(text).width;
  };
  const serif = (s) => `400 ${s}px ${SERIF}`;
  const serifItalic = (s) => `italic 400 ${s}px ${SERIF}`;
  const sans = (s) => `500 ${s}px ${SANS}`;
  const sansBold = (s) => `700 ${s}px ${SANS}`;

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  const names = coupleName(wedding, { fallback: "Our Wedding" });
  const dateStr = wedding?.wedding_date
    ? new Date(`${wedding.wedding_date}T00:00:00`).toLocaleDateString("en-SG", {
        day: "numeric", month: "long", year: "numeric",
      })
    : "";

  const pct = Math.round((wrapped.participationRate ?? 0) * 100);
  const topWords = (wrapped.topWords || []).slice(0, 6).map((w) => w.word).join("  ·  ");

  let y = isStory ? 185 : 135;

  // Eyebrow
  ctx.font = sans(isStory ? 26 : 22);
  ctx.fillStyle = pal.accent;
  ctx.fillText("WEDDING WISHES WRAPPED", cx, y);
  y += isStory ? 92 : 76;

  // Couple names
  const nameMaxW = W - 180;
  const nameSize = fitFontSize(names, { max: isStory ? 96 : 84, min: 48, width: nameMaxW, measure: measure(serif) });
  ctx.font = serif(nameSize);
  ctx.fillStyle = pal.text;
  ctx.fillText(names, cx, y);
  y += isStory ? 54 : 44;

  if (dateStr) {
    ctx.font = serifItalic(isStory ? 38 : 32);
    ctx.fillStyle = pal.muted;
    ctx.fillText(dateStr, cx, y);
    y += isStory ? 72 : 52;
  } else {
    y += 28;
  }

  // Stat cards row
  const stats = [
    { value: String(wrapped.totalWishes), label: "WISHES" },
    { value: `${pct}%`, label: "PARTICIPATION" },
    { value: wrapped.totalWords.toLocaleString(), label: "WORDS" },
    ...(wrapped.topEmoji ? [{ value: wrapped.topEmoji.emoji, label: "TOP EMOJI" }] : [{ value: String(wrapped.avgLength), label: "AVG WORDS" }]),
  ];

  const cardGap = isStory ? 26 : 32;
  const cols = isStory ? 2 : 4;
  const cardW = isStory ? 410 : 380;
  const cardH = isStory ? 210 : 195;
  const gridW = cols * cardW + (cols - 1) * cardGap;
  const startX = cx - gridW / 2;

  stats.forEach((st, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = startX + col * (cardW + cardGap);
    const cy = y + row * (cardH + cardGap);

    ctx.fillStyle = pal.cardBg;
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, cy, cardW, cardH, 20);
    ctx.fill();
    ctx.stroke();

    ctx.font = sansBold(isStory ? 68 : 60);
    ctx.fillStyle = pal.text;
    ctx.fillText(st.value, x + cardW / 2, cy + (isStory ? 116 : 106));

    ctx.font = sans(18);
    ctx.fillStyle = pal.muted;
    ctx.fillText(st.label, x + cardW / 2, cy + (isStory ? 164 : 154));
  });

  const rowsCount = Math.ceil(stats.length / cols);
  y += rowsCount * cardH + (rowsCount - 1) * cardGap + (isStory ? 84 : 64);

  // Top words band
  if (topWords) {
    ctx.font = sans(18);
    ctx.fillStyle = pal.accent;
    ctx.fillText("MOST MENTIONED WORDS", cx, y);
    y += isStory ? 54 : 46;
    const wordsSize = fitFontSize(topWords, { max: isStory ? 44 : 40, min: 24, width: W - 180, measure: measure(serifItalic) });
    ctx.font = serifItalic(wordsSize);
    ctx.fillStyle = pal.text;
    ctx.fillText(topWords, cx, y);
    y += isStory ? 86 : 64;
  }

  // AI Vibe Summary or Featured Quote
  const featured = aiSummary?.headline
    ? { eyebrow: "OUR COUPLE VIBE", heading: aiSummary.headline, body: aiSummary.vibe }
    : wrapped.pinnedWishes?.[0]
    ? { eyebrow: `FROM ${wrapped.pinnedWishes[0].name.toUpperCase()}`, heading: "", body: `“${wrapped.pinnedWishes[0].rsvp_message}”` }
    : wrapped.longestWish?.message
    ? { eyebrow: `FROM ${wrapped.longestWish.guest.name.toUpperCase()}`, heading: "", body: `“${wrapped.longestWish.message}”` }
    : null;

  if (featured) {
    const boxW = W - (isStory ? 180 : 340);
    ctx.font = sans(18);
    ctx.fillStyle = pal.accent;
    ctx.fillText(featured.eyebrow, cx, y);
    y += isStory ? 48 : 42;

    if (featured.heading) {
      const hSize = fitFontSize(featured.heading, { max: 52, min: 30, width: boxW, measure: measure(serif) });
      ctx.font = serif(hSize);
      ctx.fillStyle = pal.text;
      ctx.fillText(featured.heading, cx, y);
      y += isStory ? 54 : 46;
    }

    const qSize = isStory ? 34 : 30;
    const lines = wrapText(featured.body, { width: boxW, maxLines: isStory ? 5 : 3, measure: (t) => measure(serifItalic)(t, qSize) });
    ctx.font = serifItalic(qSize);
    ctx.fillStyle = pal.muted;
    for (const line of lines) {
      ctx.fillText(line, cx, y);
      y += Math.round(qSize * 1.45);
    }
  }

  // Footer
  ctx.font = sans(20);
  ctx.fillStyle = pal.muted;
  ctx.fillText("Thank you for celebrating with us ♡", cx, H - 86);
}

export async function downloadWrappedPng(opts) {
  await loadWrappedCardFonts();
  const canvas = document.createElement("canvas");
  drawWrappedCard(canvas, opts);
  const url = canvas.toDataURL("image/png");
  const a = document.createElement("a");
  a.href = url;
  a.download = `wishes-wrapped-${opts.format === "slide" ? "16x9" : "9x16"}.png`;
  a.click();
}
