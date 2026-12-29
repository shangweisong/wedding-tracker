import { fitFontSize, wrapText } from "../lib/invite.js";

export const INVITE_WIDTH = 1080;
export const INVITE_HEIGHT = 1920;

const SERIF = "'Cormorant Garamond', serif";
const SANS = "'DM Sans', sans-serif";
const CJK_FONT_CONFIG = {
  "zh-CN": {
    family: "Noto Serif SC",
    href: "https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;500;600&display=swap",
    serifStack: "'Cormorant Garamond', 'Noto Serif SC', 'Songti SC', 'STSong', 'PingFang SC', serif",
    sansStack: "'DM Sans', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', sans-serif",
    sample: "双方家长敬邀",
  },
  "zh-TW": {
    family: "Noto Serif TC",
    href: "https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@400;500;600&display=swap",
    serifStack: "'Cormorant Garamond', 'Noto Serif TC', 'Songti TC', 'PingFang TC', serif",
    sansStack: "'DM Sans', 'PingFang TC', 'Microsoft JhengHei', 'Noto Sans TC', sans-serif",
    sample: "雙方家長敬邀",
  },
  ja: {
    family: "Noto Serif JP",
    href: "https://fonts.googleapis.com/css2?family=Noto+Serif+JP:wght@400;500;600&display=swap",
    serifStack: "'Cormorant Garamond', 'Noto Serif JP', 'Hiragino Mincho ProN', serif",
    sansStack: "'DM Sans', 'Hiragino Sans', 'Yu Gothic', sans-serif",
    sample: "結婚式ご案内",
  },
  ko: {
    family: "Noto Serif KR",
    href: "https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@400;500;600&display=swap",
    serifStack: "'Cormorant Garamond', 'Noto Serif KR', 'AppleMyungjo', serif",
    sansStack: "'DM Sans', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif",
    sample: "결혼식 초대",
  },
};

const INK = "#2c2416";
const BROWN = "#5c4a2a";
const GOLD = "#c9a84c";
const GOLD_LIGHT = "#e8d5a3";
const GOLD_DARK = "#8a6526";
const TEXT_WIDTH = 860;
const QR_BOX = 360;
const QR_GAP = 72;
const QR_LABEL_WIDTH = QR_BOX + 48; // stays clear of the neighbouring code's label
const PIN_LINE = 44;

function ensureCjkStylesheet(locale) {
  const cfg = CJK_FONT_CONFIG[locale];
  if (!cfg || typeof document === "undefined") return;
  if (document.querySelector(`link[data-invite-font="${locale}"]`)) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = cfg.href;
  link.dataset.inviteFont = locale;
  document.head.appendChild(link);
}

// Canvas text doesn't trigger web font loading, so request each face first.
// For CJK locales, inject Noto Serif on demand and wait briefly so a slow/offline
// font CDN never blocks drawing (system CJK serif/sans still looks clean).
export const loadInviteFonts = (locale = "en") => {
  if (typeof document === "undefined" || !document.fonts?.load) return Promise.resolve();
  const requests = [
    `500 100px ${SERIF}`,
    `italic 400 60px ${SERIF}`,
    `400 32px ${SANS}`,
    `500 32px ${SANS}`,
  ].map((font) => document.fonts.load(font));

  const cfg = CJK_FONT_CONFIG[locale];
  if (cfg) {
    ensureCjkStylesheet(locale);
    requests.push(
      document.fonts.load(`500 64px '${cfg.family}'`, cfg.sample),
      document.fonts.load(`400 36px '${cfg.family}'`, cfg.sample),
    );
  }
  const wait = Promise.allSettled(requests);
  const timeout = new Promise((resolve) => setTimeout(resolve, 1800));
  return Promise.race([wait, timeout]);
};

// Lays the text out as a list of centred lines first, so the whole block
// (text + codes) can be vertically centred whatever is missing or wrapped.
export function drawInvite(canvas, content, qrCanvases) {
  canvas.width = INVITE_WIDTH;
  canvas.height = INVITE_HEIGHT;
  const ctx = canvas.getContext("2d");
  const centre = INVITE_WIDTH / 2;

  const locale = content.locale || "en";
  const cjk = CJK_FONT_CONFIG[locale] || null;
  const isSingleCjk = !!cjk && !content.bilingual;
  const serifStack = cjk ? cjk.serifStack : SERIF;
  const sansStack = cjk ? cjk.sansStack : SANS;

  const measure = (font) => (text, size) => {
    ctx.font = font(size);
    return ctx.measureText(text).width;
  };

  const rows = [];
  const add = (text, font, size, colour, before, { spacing = 0 } = {}) =>
    rows.push({ text, font: font(size), colour, spacing, height: before + size });
  const fitted = (text, font, max, min, colour, before, maxLines = 2) => {
    const size = fitFontSize(text, { max, min, width: TEXT_WIDTH, measure: measure(font) });
    wrapText(text, { width: TEXT_WIDTH, maxLines, measure: (t) => measure(font)(t, size) })
      .forEach((line, i) => add(line, font, size, colour, i ? size * 0.22 : before));
  };

  const serif = (s) => `500 ${s}px ${serifStack}`;
  const serifLight = (s) => `400 ${s}px ${serifStack}`;
  const italic = (s) => `italic 400 ${s}px ${SERIF}`;
  const sans = (s) => `400 ${s}px ${sansStack}`;
  const sansBold = (s) => `500 ${s}px ${sansStack}`;

  const eyebrow = content.eyebrow || "TOGETHER WITH THEIR FAMILIES";
  const inviteLine = content.inviteLine || "You are warmly invited to our wedding";
  const sec = content.secondary || null;

  if (sec) {
    // ── BILINGUAL LAYOUT (English + Chinese) ──
    fitted(eyebrow, sans, 24, 18, GOLD_DARK, 0, 1);
    if (sec.eyebrow) add(sec.eyebrow, serifLight, 26, GOLD_DARK, 12, { spacing: 6 });

    fitted(content.names[0], serif, 108, 60, INK, 40);
    add("&", italic, 70, GOLD_DARK, 18);
    fitted(content.names[1], serif, 108, 60, INK, 8);
    if (sec.names && sec.names.every(Boolean)) {
      fitted(`${sec.names[0]}  &  ${sec.names[1]}`, serif, 46, 30, GOLD_DARK, 24, 1);
    }

    fitted(content.greeting, italic, 54, 36, INK, 52);
    if (sec.greeting) fitted(sec.greeting, serifLight, 38, 26, INK, 14, 1);

    fitted(inviteLine, sans, 30, 22, BROWN, 20, 2);
    if (sec.inviteLine) fitted(sec.inviteLine, serifLight, 30, 22, BROWN, 12, 1);

    const hasDetails = content.date || content.meal || content.venue || content.address;
    if (hasDetails) rows.push({ rule: true, height: 46 });

    if (content.date) fitted(content.date, serif, 48, 34, INK, 38, 1);
    if (sec.date) fitted(sec.date, serifLight, 34, 24, BROWN, 14, 1);

    const mealJoined = [content.meal, sec.meal].filter(Boolean).join("  ·  ");
    if (mealJoined) fitted(mealJoined, serif, 36, 24, GOLD_DARK, 20, 1);

    if (content.venue) fitted(content.venue, sansBold, 32, 24, INK, 22);
    if (sec.venue) fitted(sec.venue, serifLight, 30, 22, INK, 10);
    if (content.address) fitted(content.address, sans, 26, 20, BROWN, 12, 2);
    if (sec.address) fitted(sec.address, sans, 24, 18, BROWN, 8, 2);
  } else {
    // ── SINGLE-LANGUAGE LAYOUT ──
    const eyebrowSpacing = locale.startsWith("zh") ? 8 : isSingleCjk ? 3 : 5;
    if (isSingleCjk) {
      add(eyebrow, serifLight, 30, GOLD_DARK, 0, { spacing: eyebrowSpacing });
    } else {
      fitted(eyebrow, sans, 26, 18, GOLD_DARK, 0, 2);
      if (rows.length === 1) rows[0].spacing = eyebrowSpacing;
    }

    fitted(content.names[0], serif, 120, 64, INK, 50);
    add("&", italic, 80, GOLD_DARK, 24);
    fitted(content.names[1], serif, 120, 64, INK, 12);

    // Avoid synthetic slant on CJK characters: use upright serif for CJK greetings.
    fitted(content.greeting, isSingleCjk ? serif : italic, isSingleCjk ? 54 : 60, 36, INK, 72);
    fitted(inviteLine, isSingleCjk ? serifLight : sans, 32, 24, BROWN, 24, 2);

    if (content.date || content.meal || content.venue || content.address) rows.push({ rule: true, height: 56 });
    if (content.date) fitted(content.date, serif, isSingleCjk ? 48 : 54, 34, INK, 50, 1);
    if (content.meal) fitted(content.meal, serif, 42, 28, GOLD_DARK, 22, 1);
    if (content.venue) fitted(content.venue, sansBold, 34, 26, INK, 26);
    if (content.address) fitted(content.address, sans, 28, 22, BROWN, 14, 3);
  }

  const qrTop = sec ? 56 : 76;
  const labelHeight = 64;
  const total = rows.reduce((sum, r) => sum + r.height, 0) + qrTop + QR_BOX + labelHeight
    + content.pins.length * PIN_LINE;
  let y = Math.max(84, (INVITE_HEIGHT - total) / 2);

  ctx.fillStyle = "#faf7f2";
  ctx.fillRect(0, 0, INVITE_WIDTH, INVITE_HEIGHT);
  ctx.lineWidth = 2;
  ctx.strokeStyle = GOLD;
  ctx.strokeRect(44, 44, INVITE_WIDTH - 88, INVITE_HEIGHT - 88);
  ctx.strokeStyle = GOLD_LIGHT;
  ctx.strokeRect(58, 58, INVITE_WIDTH - 116, INVITE_HEIGHT - 116);

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  for (const row of rows) {
    y += row.height;
    if (row.rule) {
      ctx.fillStyle = GOLD;
      ctx.fillRect(centre - 70, y, 140, 2);
      continue;
    }
    ctx.font = row.font;
    ctx.fillStyle = row.colour;
    ctx.letterSpacing = `${row.spacing}px`; // ignored by browsers without support
    ctx.fillText(row.text, centre, y);
  }
  ctx.letterSpacing = "0px";

  y += qrTop;
  const count = content.codes.length;
  let x = centre - (count * QR_BOX + (count - 1) * QR_GAP) / 2;
  // The PINs are asked for on the wedding site, so they sit under that code
  // (always the first one).
  content.pins.forEach((pin, i) => {
    const text = `${pin.label}: ${pin.value}`;
    const size = fitFontSize(text, { max: 28, min: 14, width: QR_LABEL_WIDTH, measure: measure(sans) });
    ctx.font = sans(size);
    ctx.fillStyle = BROWN;
    ctx.fillText(text, x + QR_BOX / 2, y + QR_BOX + labelHeight + 34 + i * PIN_LINE);
  });
  content.codes.forEach((code, i) => {
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = GOLD_LIGHT;
    ctx.beginPath();
    ctx.roundRect(x, y, QR_BOX, QR_BOX, 24);
    ctx.fill();
    ctx.stroke();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qrCanvases[i], x + 10, y + 10, QR_BOX - 20, QR_BOX - 20);
    const labelSize = fitFontSize(code.label, { max: 34, min: 18, width: QR_LABEL_WIDTH, measure: measure(sansBold) });
    ctx.font = sansBold(labelSize);
    ctx.fillStyle = INK;
    ctx.fillText(code.label, x + QR_BOX / 2, y + QR_BOX + 52);
    x += QR_BOX + QR_GAP;
  });
}
