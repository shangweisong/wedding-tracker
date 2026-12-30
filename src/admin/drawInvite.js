import { fitFontSize, wrapText } from "../lib/invite.js";

export const INVITE_WIDTH = 1080;
export const INVITE_HEIGHT = 1920;

const SERIF = "'Cormorant Garamond', serif";
const SANS = "'DM Sans', sans-serif";

const FONT_SHEETS = {
  "noto-serif-zh-CN": "https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;500;600&display=swap",
  "noto-serif-zh-TW": "https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@400;500;600&display=swap",
  "noto-serif-ja": "https://fonts.googleapis.com/css2?family=Noto+Serif+JP:wght@400;500;600&display=swap",
  "noto-serif-ko": "https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@400;500;600&display=swap",
  "noto-sans-zh-CN": "https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@300;400;500&display=swap",
  "noto-sans-zh-TW": "https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@300;400;500&display=swap",
  "noto-sans-ja": "https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@300;400;500&display=swap",
  "noto-sans-ko": "https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@300;400;500&display=swap",
  "great-vibes": "https://fonts.googleapis.com/css2?family=Great+Vibes&display=swap",
  "playfair-display": "https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,500;0,600;1,400&display=swap",
  cinzel: "https://fonts.googleapis.com/css2?family=Cinzel:wght@400;500;600&display=swap",
  "ma-shan-zheng": "https://fonts.googleapis.com/css2?family=Ma+Shan+Zheng&display=swap",
  "lxgw-wenkai-tc": "https://fonts.googleapis.com/css2?family=LXGW+WenKai+TC:wght@400;700&display=swap",
  "zcool-xiaowei": "https://fonts.googleapis.com/css2?family=ZCOOL+XiaoWei&display=swap",
};

const CJK_BASE = {
  "zh-CN": {
    serifFamily: "Noto Serif SC",
    serifSheet: "noto-serif-zh-CN",
    serifFallback: "'Noto Serif SC', 'Songti SC', 'STSong', 'PingFang SC', serif",
    sansFamily: "Noto Sans SC",
    sansSheet: "noto-sans-zh-CN",
    sansFallback: "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
    sample: "双方家长敬邀诚挚邀请您出席我们的婚礼晚宴午宴",
  },
  "zh-TW": {
    serifFamily: "Noto Serif TC",
    serifSheet: "noto-serif-zh-TW",
    serifFallback: "'Noto Serif TC', 'Songti TC', 'PingFang TC', serif",
    sansFamily: "Noto Sans TC",
    sansSheet: "noto-sans-zh-TW",
    sansFallback: "'Noto Sans TC', 'PingFang TC', 'Microsoft JhengHei', sans-serif",
    sample: "雙方家長敬邀誠摯邀請您出席我們的婚禮晚宴午宴",
  },
  ja: {
    serifFamily: "Noto Serif JP",
    serifSheet: "noto-serif-ja",
    serifFallback: "'Noto Serif JP', 'Hiragino Mincho ProN', serif",
    sansFamily: "Noto Sans JP",
    sansSheet: "noto-sans-ja",
    sansFallback: "'Noto Sans JP', 'Hiragino Sans', 'Yu Gothic', sans-serif",
    sample: "結婚式ご案内",
  },
  ko: {
    serifFamily: "Noto Serif KR",
    serifSheet: "noto-serif-ko",
    serifFallback: "'Noto Serif KR', 'AppleMyungjo', serif",
    sansFamily: "Noto Sans KR",
    sansSheet: "noto-sans-ko",
    sansFallback: "'Noto Sans KR', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif",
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

const loadedSheets = new Map();

function ensureFontStylesheet(sheetKey) {
  const href = FONT_SHEETS[sheetKey];
  if (!href || typeof document === "undefined") return Promise.resolve();
  if (loadedSheets.has(sheetKey)) return loadedSheets.get(sheetKey);
  const existing = document.querySelector(`link[data-invite-font="${sheetKey}"]`);
  if (existing) {
    const done = Promise.resolve();
    loadedSheets.set(sheetKey, done);
    return done;
  }
  const promise = new Promise((resolve) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.dataset.inviteFont = sheetKey;
    const finish = () => resolve();
    link.addEventListener("load", finish, { once: true });
    link.addEventListener("error", finish, { once: true });
    setTimeout(finish, 1500);
    document.head.appendChild(link);
  });
  loadedSheets.set(sheetKey, promise);
  return promise;
}

// Resolve font stacks, weights, and optical sizing for a (locale, fontStyle) pair.
function resolveTypography(locale = "en", fontStyle = "classic") {
  const cjk = CJK_BASE[locale] || null;
  const isZh = locale === "zh-CN" || locale === "zh-TW";
  const sansStack = cjk ? `'DM Sans', ${cjk.sansFallback}` : SANS;
  const baseSerifStack = cjk ? `'Cormorant Garamond', ${cjk.serifFallback}` : SERIF;

  if (fontStyle === "calligraphy") {
    const cjkDisplay = isZh
      ? `'Ma Shan Zheng', ${cjk.serifFallback}`
      : cjk ? cjk.serifFallback : "";
    const latinDisplay = "'Great Vibes', 'Cormorant Garamond', cursive";
    const displayStack = cjk ? `${latinDisplay}, ${cjkDisplay}` : latinDisplay;
    const cjkNameStack = isZh
      ? `'Ma Shan Zheng', 'KaiTi', 'STKaiti', ${cjk.serifFallback}`
      : baseSerifStack;
    return {
      cjk,
      sheets: [
        "great-vibes",
        ...(cjk ? [cjk.serifSheet] : []),
        ...(isZh ? ["ma-shan-zheng"] : []),
      ],
      loadSpecs: [
        { font: "400 112px 'Great Vibes'", useSample: false },
        ...(cjk ? [{ font: `400 40px '${cjk.serifFamily}'`, useSample: true }] : []),
        ...(isZh ? [{ font: "400 96px 'Ma Shan Zheng'", useSample: true }] : []),
      ],
      nameFont: (s) => `400 ${s}px ${isZh ? `'Great Vibes', ${cjkNameStack}` : displayStack}`,
      secondaryNameFont: (s) => `400 ${s}px ${cjkNameStack}`,
      ampFont: (s) => `400 ${s}px ${latinDisplay}`,
      greetingLatinFont: (s) => `400 ${s}px ${latinDisplay}`,
      greetingCjkFont: (s) => `400 ${s}px ${cjkNameStack}`,
      serif: (s) => `500 ${s}px ${baseSerifStack}`,
      serifLight: (s) => `400 ${s}px ${baseSerifStack}`,
      sans: (s) => `400 ${s}px ${sansStack}`,
      sansBold: (s) => `500 ${s}px ${sansStack}`,
      nameMaxSingle: isZh ? 124 : 138,
      nameMaxBilingual: 124,
      secNameMax: 58,
      greetingMaxSingle: isZh ? 62 : 70,
      greetingMaxBilingual: 64,
      nameSpacing: 0,
    };
  }

  if (fontStyle === "kaiti") {
    const kaitiCjk = isZh
      ? `'LXGW WenKai TC', 'KaiTi', 'STKaiti', ${cjk.serifFallback}`
      : cjk ? cjk.serifFallback : "";
    const kaitiStack = cjk ? `'Playfair Display', ${kaitiCjk}` : "'Playfair Display', 'Cormorant Garamond', serif";
    const latinPlayfair = "'Playfair Display', 'Cormorant Garamond', serif";
    return {
      cjk,
      sheets: [
        "playfair-display",
        ...(cjk ? [cjk.serifSheet] : []),
        ...(isZh ? ["lxgw-wenkai-tc"] : []),
      ],
      loadSpecs: [
        { font: "500 96px 'Playfair Display'", useSample: false },
        { font: "italic 400 54px 'Playfair Display'", useSample: false },
        ...(cjk ? [{ font: `400 40px '${cjk.serifFamily}'`, useSample: true }] : []),
        ...(isZh ? [{ font: "400 64px 'LXGW WenKai TC'", useSample: true }] : []),
      ],
      nameFont: (s) => `${isZh ? 400 : 500} ${s}px ${kaitiStack}`,
      secondaryNameFont: (s) => `400 ${s}px ${kaitiStack}`,
      ampFont: (s) => `italic 400 ${s}px ${latinPlayfair}`,
      greetingLatinFont: (s) => `italic 400 ${s}px ${latinPlayfair}`,
      greetingCjkFont: (s) => `400 ${s}px ${kaitiStack}`,
      serif: (s) => `${isZh ? 400 : 500} ${s}px ${kaitiStack}`,
      serifLight: (s) => `400 ${s}px ${kaitiStack}`,
      sans: (s) => `400 ${s}px ${sansStack}`,
      sansBold: (s) => `500 ${s}px ${sansStack}`,
      nameMaxSingle: isZh ? 114 : 106,
      nameMaxBilingual: 96,
      secNameMax: 50,
      greetingMaxSingle: 54,
      greetingMaxBilingual: 50,
      nameSpacing: 0,
    };
  }

  if (fontStyle === "editorial") {
    const xiaoWeiStack = isZh
      ? `'Cinzel', 'ZCOOL XiaoWei', ${cjk.serifFallback}`
      : cjk ? `'Cinzel', ${cjk.serifFallback}` : "'Cinzel', 'Cormorant Garamond', serif";
    const cjkEditorial = isZh
      ? `'ZCOOL XiaoWei', ${cjk.serifFallback}`
      : baseSerifStack;
    return {
      cjk,
      sheets: [
        "cinzel",
        ...(cjk ? [cjk.serifSheet] : []),
        ...(isZh ? ["zcool-xiaowei"] : []),
      ],
      loadSpecs: [
        { font: "500 92px 'Cinzel'", useSample: false },
        ...(cjk ? [{ font: `400 40px '${cjk.serifFamily}'`, useSample: true }] : []),
        ...(isZh ? [{ font: "400 72px 'ZCOOL XiaoWei'", useSample: true }] : []),
      ],
      nameFont: (s) => `500 ${s}px ${xiaoWeiStack}`,
      secondaryNameFont: (s) => `400 ${s}px ${cjkEditorial}`,
      ampFont: (s) => `italic 400 ${s}px ${SERIF}`,
      greetingLatinFont: (s) => `italic 400 ${s}px ${SERIF}`,
      greetingCjkFont: (s) => `400 ${s}px ${cjkEditorial}`,
      serif: (s) => `400 ${s}px ${isZh ? cjkEditorial : baseSerifStack}`,
      serifLight: (s) => `400 ${s}px ${isZh ? cjkEditorial : baseSerifStack}`,
      sans: (s) => `400 ${s}px ${sansStack}`,
      sansBold: (s) => `500 ${s}px ${sansStack}`,
      nameMaxSingle: isZh ? 116 : 94,
      nameMaxBilingual: 86,
      secNameMax: 50,
      greetingMaxSingle: 56,
      greetingMaxBilingual: 54,
      nameSpacing: isZh ? 4 : 3,
    };
  }

  if (fontStyle === "minimal") {
    return {
      cjk,
      sheets: cjk ? [cjk.sansSheet] : [],
      loadSpecs: cjk
        ? [
          { font: `300 72px '${cjk.sansFamily}'`, useSample: true },
          { font: `400 36px '${cjk.sansFamily}'`, useSample: true },
        ]
        : [],
      nameFont: (s) => `300 ${s}px ${sansStack}`,
      secondaryNameFont: (s) => `400 ${s}px ${sansStack}`,
      ampFont: (s) => `300 ${s}px ${SANS}`,
      greetingLatinFont: (s) => `400 ${s}px ${SANS}`,
      greetingCjkFont: (s) => `400 ${s}px ${sansStack}`,
      serif: (s) => `500 ${s}px ${sansStack}`,
      serifLight: (s) => `400 ${s}px ${sansStack}`,
      sans: (s) => `400 ${s}px ${sansStack}`,
      sansBold: (s) => `500 ${s}px ${sansStack}`,
      nameMaxSingle: isZh ? 104 : 96,
      nameMaxBilingual: 86,
      secNameMax: 44,
      greetingMaxSingle: 46,
      greetingMaxBilingual: 44,
      nameSpacing: isZh ? 6 : 3,
    };
  }

  // Default: "classic" (Cormorant Garamond + DM Sans + Noto Serif CJK)
  return {
    cjk,
    sheets: cjk ? [cjk.serifSheet] : [],
    loadSpecs: cjk
      ? [
        { font: `500 64px '${cjk.serifFamily}'`, useSample: true },
        { font: `400 36px '${cjk.serifFamily}'`, useSample: true },
      ]
      : [],
    nameFont: (s) => `500 ${s}px ${baseSerifStack}`,
    secondaryNameFont: (s) => `500 ${s}px ${baseSerifStack}`,
    ampFont: (s) => `italic 400 ${s}px ${SERIF}`,
    greetingLatinFont: (s) => `italic 400 ${s}px ${SERIF}`,
    greetingCjkFont: (s) => `500 ${s}px ${baseSerifStack}`,
    serif: (s) => `500 ${s}px ${baseSerifStack}`,
    serifLight: (s) => `400 ${s}px ${baseSerifStack}`,
    sans: (s) => `400 ${s}px ${sansStack}`,
    sansBold: (s) => `500 ${s}px ${sansStack}`,
    nameMaxSingle: 120,
    nameMaxBilingual: 108,
    secNameMax: 46,
    greetingMaxSingle: cjk ? 54 : 60,
    greetingMaxBilingual: 54,
    nameSpacing: 0,
  };
}

// Canvas text doesn't trigger web font loading, so request each face first.
// For CJK & optional display fonts, inject stylesheets on demand and pass the
// actual card text so unicode-range subsets for the couple's names load before
// drawing, bounded by a timeout so a slow/offline CDN never blocks export.
export const loadInviteFonts = async (locale = "en", fontStyle = "classic", sampleText = "") => {
  if (typeof document === "undefined" || !document.fonts?.load) return;
  const typo = resolveTypography(locale, fontStyle);
  const timeout = new Promise((resolve) => setTimeout(resolve, 2600));

  const work = (async () => {
    if (typo.sheets.length) {
      await Promise.allSettled(typo.sheets.map(ensureFontStylesheet));
    }
    const requests = [
      `500 100px ${SERIF}`,
      `italic 400 60px ${SERIF}`,
      `300 84px ${SANS}`,
      `400 32px ${SANS}`,
      `500 32px ${SANS}`,
    ].map((font) => document.fonts.load(font));

    const sample = `${typo.cjk?.sample || ""}${sampleText || ""}`;
    for (const spec of typo.loadSpecs) {
      requests.push(
        spec.useSample && sample
          ? document.fonts.load(spec.font, sample)
          : document.fonts.load(spec.font),
      );
    }
    await Promise.allSettled(requests);
  })();

  await Promise.race([work, timeout]);
};

// Lays the text out as a list of centred lines first, so the whole block
// (text + codes) can be vertically centred whatever is missing or wrapped.
export function drawInvite(canvas, content, qrCanvases, options = {}) {
  canvas.width = INVITE_WIDTH;
  canvas.height = INVITE_HEIGHT;
  const ctx = canvas.getContext("2d");
  const centre = INVITE_WIDTH / 2;

  const locale = content.locale || "en";
  const fontStyle = options.fontStyle || content.fontStyle || "classic";
  const typo = resolveTypography(locale, fontStyle);
  const { cjk, serif, serifLight, sans, sansBold } = typo;
  const isSingleCjk = !!cjk && !content.bilingual;

  const measure = (font) => (text, size) => {
    ctx.font = font(size);
    return ctx.measureText(text).width;
  };

  const rows = [];
  const add = (text, font, size, colour, before, { spacing = 0 } = {}) =>
    rows.push({ text, font: font(size), colour, spacing, height: before + size });
  const fitted = (text, font, max, min, colour, before, maxLines = 2, { spacing = 0 } = {}) => {
    const size = fitFontSize(text, { max, min, width: TEXT_WIDTH, measure: measure(font) });
    wrapText(text, { width: TEXT_WIDTH, maxLines, measure: (t) => measure(font)(t, size) })
      .forEach((line, i) => add(line, font, size, colour, i ? size * 0.22 : before, { spacing }));
  };

  const eyebrow = content.eyebrow || "TOGETHER WITH THEIR FAMILIES";
  const inviteLine = content.inviteLine || "You are warmly invited to our wedding";
  const sec = content.secondary || null;

  if (sec) {
    // ── BILINGUAL LAYOUT (English + Chinese) ──
    fitted(eyebrow, sans, 24, 18, GOLD_DARK, 0, 1);
    if (sec.eyebrow) add(sec.eyebrow, serifLight, 26, GOLD_DARK, 12, { spacing: 6 });

    fitted(content.names[0], typo.nameFont, typo.nameMaxBilingual, 56, INK, 40, 2, { spacing: typo.nameSpacing });
    add("&", typo.ampFont, 70, GOLD_DARK, 18);
    fitted(content.names[1], typo.nameFont, typo.nameMaxBilingual, 56, INK, 8, 2, { spacing: typo.nameSpacing });
    if (sec.names && sec.names.every(Boolean)) {
      fitted(`${sec.names[0]}  &  ${sec.names[1]}`, typo.secondaryNameFont, typo.secNameMax, 30, GOLD_DARK, 24, 1, { spacing: typo.nameSpacing ? 3 : 0 });
    }

    fitted(content.greeting, typo.greetingLatinFont, typo.greetingMaxBilingual, 34, INK, 52);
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

    fitted(content.names[0], typo.nameFont, typo.nameMaxSingle, 60, INK, 50, 2, { spacing: typo.nameSpacing });
    add("&", typo.ampFont, 80, GOLD_DARK, 24);
    fitted(content.names[1], typo.nameFont, typo.nameMaxSingle, 60, INK, 12, 2, { spacing: typo.nameSpacing });

    // Avoid synthetic slant on CJK characters: use upright display/serif for CJK greetings.
    fitted(
      content.greeting,
      isSingleCjk ? typo.greetingCjkFont : typo.greetingLatinFont,
      typo.greetingMaxSingle,
      34,
      INK,
      72,
    );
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
