import { fitFontSize, wrapText } from "../lib/invite.js";

export const INVITE_WIDTH = 1080;
export const INVITE_HEIGHT = 1920;

const SERIF = "'Cormorant Garamond', serif";
const SANS = "'DM Sans', sans-serif";
const INK = "#2c2416";
const BROWN = "#5c4a2a";
const GOLD = "#c9a84c";
const GOLD_LIGHT = "#e8d5a3";
const GOLD_DARK = "#8a6526";
const TEXT_WIDTH = 860;
const QR_BOX = 360;
const QR_GAP = 72;
const PIN_WIDTH = QR_BOX + 48; // stays clear of the neighbouring code's label
const PIN_LINE = 44;

// Canvas text doesn't trigger web font loading, so request each face first.
// A failed load still leaves the fallback fonts usable.
export const loadInviteFonts = () =>
  Promise.allSettled(
    [`500 100px ${SERIF}`, `italic 400 60px ${SERIF}`, `400 32px ${SANS}`, `500 32px ${SANS}`]
      .map((font) => document.fonts.load(font)),
  );

// Lays the text out as a list of centred lines first, so the whole block
// (text + codes) can be vertically centred whatever is missing or wrapped.
export function drawInvite(canvas, content, qrCanvases) {
  canvas.width = INVITE_WIDTH;
  canvas.height = INVITE_HEIGHT;
  const ctx = canvas.getContext("2d");
  const centre = INVITE_WIDTH / 2;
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
      .forEach((line, i) => add(line, font, size, colour, i ? size * 0.2 : before));
  };
  const serif = (s) => `500 ${s}px ${SERIF}`;
  const italic = (s) => `italic 400 ${s}px ${SERIF}`;
  const sans = (s) => `400 ${s}px ${SANS}`;
  const sansBold = (s) => `500 ${s}px ${SANS}`;

  add("TOGETHER WITH THEIR FAMILIES", sans, 26, GOLD_DARK, 0, { spacing: 5 });
  fitted(content.names[0], serif, 120, 64, INK, 50);
  add("&", italic, 80, GOLD_DARK, 24);
  fitted(content.names[1], serif, 120, 64, INK, 12);
  fitted(content.greeting, italic, 60, 40, INK, 74);
  add("You are warmly invited to our wedding", sans, 32, BROWN, 24);
  if (content.date || content.meal || content.venue || content.address) rows.push({ rule: true, height: 56 });
  if (content.date) add(content.date, serif, 54, INK, 50);
  if (content.meal) add(content.meal, serif, 42, GOLD_DARK, 22);
  if (content.venue) fitted(content.venue, sansBold, 34, 28, INK, 26);
  if (content.address) fitted(content.address, sans, 28, 24, BROWN, 14, 3);

  const qrTop = 76;
  const labelHeight = 64;
  const total = rows.reduce((sum, r) => sum + r.height, 0) + qrTop + QR_BOX + labelHeight
    + content.pins.length * PIN_LINE;
  let y = (INVITE_HEIGHT - total) / 2;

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
    const size = fitFontSize(text, { max: 28, min: 14, width: PIN_WIDTH, measure: measure(sans) });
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
    ctx.font = sansBold(34);
    ctx.fillStyle = INK;
    ctx.fillText(code.label, x + QR_BOX / 2, y + QR_BOX + 52);
    x += QR_BOX + QR_GAP;
  });
}
