// Pure stats engine for Wedding Wishes Wrapped — no side effects, fully testable.
import { coupleName } from '../lib/coupleName.js';

const STOP_WORDS = new Set([
  'a','an','the','and','or','but','is','are','was','were','be','been','being',
  'have','has','had','do','does','did','will','would','shall','should','may',
  'might','must','can','could','i','you','he','she','it','we','they','me',
  'him','her','us','them','my','your','his','its','our','their','this','that',
  'these','those','to','of','in','on','at','for','with','by','from','up',
  'about','into','through','during','before','after','above','below','between',
  'so','if','as','all','not','no','yes','just','very','also','then','than',
  'when','where','who','what','how','some','any','each','every','both',
  'get','got','go','going','make','made','see','know','think','want','like',
  'll','ve','re','d','s','t','m',
  // Common English contractions (kept intact by Intl.Segmenter word boundaries)
  "i'm","you're","we're","they're","he's","she's","it's","that's","there's",
  "i've","you've","we've","they've","i'll","you'll","we'll","they'll",
  "i'd","you'd","we'd","they'd","can't","won't","don't","doesn't","didn't",
  "isn't","aren't","wasn't","weren't","haven't","hasn't","hadn't","wouldn't",
  "couldn't","shouldn't","let's",
  // Common CJK filler pronouns/connectors
  '你们','我们','他们','她们','可以','就是','非常','真的','一起','大家',
]);

const EMOJI_TEST_RE = /\p{Extended_Pictographic}/u;
const EXCLAMATION_RE = /[!！]/g;
const WORD_SEGMENTER = typeof Intl !== 'undefined' && Intl.Segmenter
  ? new Intl.Segmenter(undefined, { granularity: 'word' })
  : null;
const GRAPHEME_SEGMENTER = typeof Intl !== 'undefined' && Intl.Segmenter
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : null;

const CREW_LABELS = {
  family: 'Family',
  colleagues: 'Colleagues',
  friends: 'Friends',
  army: 'Army Buddies',
  primary_school: 'Primary School',
  secondary_school: 'Secondary School',
  tertiary: 'Tertiary',
  university: 'University',
  other: 'Other',
  complicated: "It's Complicated",
  secret: "It's a Secret",
};

export const AWARD_DEFS = [
  { key: 'mostWords',        icon: '✍️', title: 'Most Words Written' },
  { key: 'mostEnthusiastic', icon: '🎉', title: 'Most Enthusiastic' },
  { key: 'mostEmoji',        icon: '😄', title: 'Emoji Champion' },
  { key: 'mostPoetic',       icon: '🌸', title: 'Most Poetic' },
  { key: 'fewestWords',      icon: '💌', title: 'Keeping It Short & Sweet' },
  { key: 'firstToWish',      icon: '⚡', title: 'First to Send Love' },
  { key: 'lastToWish',       icon: '⏰', title: 'Better Late Than Never' },
];

export const MAX_PINNED_WISHES = 6;

function normalizeWord(raw) {
  return raw
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/^'+|'+$/g, '');
}

function msgWords(msg) {
  const trimmed = (msg || '').trim();
  if (!trimmed) return [];
  if (WORD_SEGMENTER) {
    const words = [];
    for (const seg of WORD_SEGMENTER.segment(trimmed)) {
      if (seg.isWordLike) words.push(seg.segment);
    }
    return words;
  }
  return trimmed.split(/\s+/).filter((w) => w.length > 0);
}

function tokenize(text, excludedWordSet) {
  return msgWords(text)
    .map(normalizeWord)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w) && !excludedWordSet.has(w));
}

function msgEmojis(msg) {
  const text = msg || '';
  if (!text) return [];
  if (GRAPHEME_SEGMENTER) {
    const out = [];
    for (const seg of GRAPHEME_SEGMENTER.segment(text)) {
      if (EMOJI_TEST_RE.test(seg.segment)) out.push(seg.segment);
    }
    return out;
  }
  return text.match(/\p{Extended_Pictographic}/gu) || [];
}

// Project a guest down to the display-only fields Wishes Wrapped needs so
// couple-only columns (angbao_amount, notes, email, phone, rsvp_token) never
// enter the serialized localStorage session payload.
function safeGuest(g) {
  return {
    id: g.id,
    name: g.name,
    party: g.party ?? null,
    relationship_group: g.relationship_group ?? '',
    friend_subgroup: g.friend_subgroup ?? '',
    rsvp_status: g.rsvp_status ?? 'confirmed',
    rsvp_at: g.rsvp_at ?? null,
    rsvp_message: g.rsvp_message ?? '',
  };
}

function toIdSet(list) {
  if (!list) return new Set();
  return list instanceof Set ? list : new Set(list);
}

function crewKeyFor(g) {
  if (g.relationship_group === 'friends' && g.friend_subgroup) return g.friend_subgroup;
  return g.relationship_group || '';
}

function formatShortDate(iso) {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  return new Date(ts).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' });
}

// ─── Slide toggle & formatting helpers ────────────────────────────────────────

// Returns whether a toggleable slide key should render.
// null / undefined = legacy fallback (show all); explicit empty Array/Set = show none.
export function isSlideEnabled(enabledSlides, key) {
  if (enabledSlides == null) return true;
  if (enabledSlides instanceof Set) return enabledSlides.has(key);
  if (Array.isArray(enabledSlides)) return enabledSlides.includes(key);
  return true;
}

// Truncate long quotes cleanly on a word boundary (or grapheme-safe fallback
// for CJK strings without spaces) instead of chopping mid-word.
export function truncateQuote(text, maxLen = 280) {
  const s = (text || '').trim();
  if (s.length <= maxLen) return s;
  const slice = s.slice(0, maxLen).trimEnd();
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(maxLen * 0.6) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[,;:\s]+$/, '')}…`;
}

// Adaptive auto-advance timing (#122): quick for title/outro, longer for dense
// quotes, AI summaries, and the Wall of Wishes montage.
export function slideDurationMs({ kind, textLength = 0 } = {}, speedMultiplier = 1) {
  let base = 8000;
  if (kind === 'title' || kind === 'thanks') base = 6000;
  else if (kind === 'award' || kind === 'spotlight') {
    base = Math.min(13000, Math.max(7500, 6500 + Math.round(textLength * 20)));
  } else if (kind === 'wall') base = 12000;
  else if (kind === 'aiSummary') base = 11000;
  else if (kind === 'crew' || kind === 'words') base = 9500;
  const mult = Number.isFinite(speedMultiplier) && speedMultiplier > 0 ? speedMultiplier : 1;
  return Math.max(2500, Math.round(base * mult));
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Build a standalone, print-friendly HTML keepsake book of all curated wishes (#122).
// What the admin tab last saved for the presentation and keepsake tabs.
export function readStoredSession() {
  try {
    const raw = localStorage.getItem('wishesWrappedSession');
    if (raw) return JSON.parse(raw);
  } catch { /* malformed — treated as no data */ }
  return null;
}

export function buildKeepsakeHtml({ wrapped, wedding, aiSummary = null }) {
  const names = coupleName(wedding, { fallback: 'Our Wedding' });
  const date = wedding?.wedding_date
    ? new Date(`${wedding.wedding_date}T00:00:00`).toLocaleDateString('en-SG', {
        day: 'numeric', month: 'long', year: 'numeric',
      })
    : '';
  const wishes = wrapped?.allWishes || [];
  const pct = Math.round((wrapped?.participationRate ?? 0) * 100);

  const summaryBlock = aiSummary?.headline
    ? `<section class="summary">
        <div class="label">What Your Guests Said</div>
        <h2>${escapeHtml(aiSummary.headline)}</h2>
        <p>${escapeHtml(aiSummary.vibe)}</p>
        ${(aiSummary.themes || []).length
          ? `<div class="chips">${aiSummary.themes.map((th) => `<span class="chip">${escapeHtml(th)}</span>`).join('')}</div>`
          : ''}
      </section>`
    : '';

  const cards = wishes.map((w) => `
    <article class="wish-card">
      <p class="wish-quote">“${escapeHtml(w.rsvp_message)}”</p>
      <div class="wish-author">— ${escapeHtml(w.name)}${w.rsvp_status === 'declined' ? ' <span class="tag">Sent from afar</span>' : ''}</div>
    </article>`).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Wedding Wishes Keepsake — ${escapeHtml(names)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 36px 24px; background: #faf7f2; color: #2c2416; font-family: Georgia, 'Times New Roman', serif; }
  .book { max-width: 820px; margin: 0 auto; }
  header { text-align: center; padding-bottom: 28px; border-bottom: 1px solid rgba(201,168,76,0.35); margin-bottom: 28px; }
  .eyebrow { font-family: system-ui, sans-serif; font-size: 11px; letter-spacing: 0.2em; text-transform: uppercase; color: #8a6526; }
  h1 { font-size: 40px; font-weight: 400; margin: 10px 0 6px; }
  .date { font-style: italic; color: #5c4a2a; font-size: 18px; }
  .stats { display: flex; justify-content: center; gap: 28px; flex-wrap: wrap; margin-top: 20px; font-family: system-ui, sans-serif; font-size: 13px; color: #5c4a2a; }
  .summary { background: #fff; border: 1px solid rgba(201,168,76,0.3); border-radius: 12px; padding: 22px 26px; margin-bottom: 28px; text-align: center; }
  .summary .label { font-family: system-ui, sans-serif; font-size: 10px; letter-spacing: 0.18em; text-transform: uppercase; color: #8a6526; }
  .summary h2 { margin: 8px 0; font-size: 26px; font-weight: 400; }
  .summary p { margin: 0 0 12px; font-style: italic; color: #5c4a2a; line-height: 1.6; }
  .chips { display: flex; justify-content: center; gap: 8px; flex-wrap: wrap; }
  .chip { font-family: system-ui, sans-serif; font-size: 12px; padding: 4px 12px; border-radius: 999px; background: rgba(201,168,76,0.12); color: #5c4a2a; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 16px; }
  .wish-card { background: #fff; border: 1px solid rgba(201,168,76,0.22); border-radius: 12px; padding: 18px 20px; break-inside: avoid; }
  .wish-quote { margin: 0 0 12px; font-size: 15px; line-height: 1.65; font-style: italic; color: #2c2416; }
  .wish-author { font-family: system-ui, sans-serif; font-size: 12px; font-weight: 600; color: #5c4a2a; }
  .tag { font-weight: 400; opacity: 0.65; }
  @media print {
    body { background: #fff; padding: 0; }
    .wish-card, .summary { box-shadow: none; }
  }
</style>
</head>
<body>
  <main class="book">
    <header>
      <div class="eyebrow">Wedding Wishes Keepsake</div>
      <h1>${escapeHtml(names)}</h1>
      ${date ? `<div class="date">${escapeHtml(date)}</div>` : ''}
      <div class="stats">
        <span><strong>${wrapped?.totalWishes ?? 0}</strong> wishes</span>
        <span><strong>${pct}%</strong> participation</span>
        <span><strong>${(wrapped?.totalWords ?? 0).toLocaleString()}</strong> words</span>
        <span><strong>${wrapped?.totalEmojis ?? 0}</strong> emojis</span>
      </div>
    </header>
    ${summaryBlock}
    <section class="grid">${cards}</section>
  </main>
</body>
</html>`;
}

// ─── Participation commentary ─────────────────────────────────────────────────
export function participationComment(rate, count) {
  if (count === 0)  return "Everyone came for the food, apparently 🍽️";
  if (rate === 1)   return "Every. Single. Guest. You are SO loved 🥹";
  if (rate >= 0.85) return "Basically everyone had something to say — you are well loved 🥹";
  if (rate >= 0.65) return "Your guests really showed up for you 💝";
  if (rate >= 0.50) return "More than half your guests wrote something 🎉";
  if (rate >= 0.35) return "A solid group had things to say ✍️";
  if (rate >= 0.15) return "A few kind souls took a moment to write 💬";
  return "Seems like most guests were here for the food... and that's okay 🍽️";
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
function shuffled(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ─── Main computation ─────────────────────────────────────────────────────────
export function computeWrapped(guests, options = {}) {
  const {
    includeDeclined = false,
    excludedGuestIds = null,
    excludedWords = null,
    hallOfSilenceIds = null,
    pinnedGuestIds = null,
  } = options;

  const excludedGuests = toIdSet(excludedGuestIds);
  const excludedWordSet = new Set(
    [...(excludedWords ? (excludedWords instanceof Set ? excludedWords : excludedWords) : [])]
      .map((w) => normalizeWord(String(w)))
      .filter(Boolean)
  );

  // Plus-one child rows (#38) never get a well-wishes input on the RSVP form.
  const primaryGuests = guests.filter((g) => !g.primary_guest_id);
  // Attending primaries drive participation rate, sides, and Hall of Silence.
  // Guests without an explicit rsvp_status (e.g., unit-test fixtures) default to attending.
  const attendingGuests = primaryGuests.filter((g) => !g.rsvp_status || g.rsvp_status === 'confirmed');
  const totalGuests = attendingGuests.length;

  // Wishers: attending non-excluded guests with a message, plus optionally
  // non-excluded declined guests who still sent warm wishes from afar (#118).
  const wishPool = includeDeclined
    ? primaryGuests.filter((g) => !g.rsvp_status || g.rsvp_status === 'confirmed' || g.rsvp_status === 'declined')
    : attendingGuests;
  const wishers = wishPool.filter(
    (g) => !excludedGuests.has(g.id) && (g.rsvp_message || '').trim().length > 0
  );
  const attendingWisherCount = attendingGuests.filter(
    (g) => !excludedGuests.has(g.id) && (g.rsvp_message || '').trim().length > 0
  ).length;

  // Eligible Hall of Silence candidates: attending primaries without a wish,
  // excluding family/elders and any moderated-out guests.
  const eligibleSilentGuests = attendingGuests
    .filter((g) => !excludedGuests.has(g.id) && !(g.rsvp_message || '').trim() && g.relationship_group !== 'family')
    .map(safeGuest);

  const pickSilentGuests = () => {
    if (Array.isArray(hallOfSilenceIds)) {
      const byId = new Map(eligibleSilentGuests.map((s) => [s.id, s]));
      return hallOfSilenceIds.map((id) => byId.get(id)).filter(Boolean);
    }
    return shuffled(eligibleSilentGuests).slice(0, 3);
  };

  const empty = {
    totalGuests, totalWishes: 0, totalWords: 0, avgLength: 0, participationRate: 0,
    longestWish: null, shortestWish: null, topWords: [], awards: {},
    silentGuests: [], eligibleSilentGuests,
    allWishes: [], pinnedWishes: [], crewStats: [],
    sides: {
      bride: { total: 0, wishers: 0, avgWords: 0, emojiCount: 0, participationRate: 0, avgEmojis: 0 },
      groom: { total: 0, wishers: 0, avgWords: 0, emojiCount: 0, participationRate: 0, avgEmojis: 0 },
    },
    clusters: { essayists: 0, brief: 0, emojiLovers: 0, shouty: 0 },
    totalEmojis: 0, topEmoji: null, topEmojiRanking: [], topOpeningWord: null, novelPages: 0,
  };

  if (wishers.length === 0) return empty;

  // ── Word cloud ──
  const freq = new Map();
  for (const g of wishers) {
    for (const w of tokenize(g.rsvp_message, excludedWordSet)) {
      freq.set(w, (freq.get(w) || 0) + 1);
    }
  }
  const topWords = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 30)
    .map(([word, count]) => ({ word, count }));

  // ── Per-guest stats ──
  const stats = wishers.map((g) => {
    const msg = (g.rsvp_message || '').trim();
    const words = msgWords(msg);
    const emojis = msgEmojis(msg).length;
    const exclamations = (msg.match(EXCLAMATION_RE) || []).length;
    const unique = new Set(words.map(normalizeWord).filter((w) => w.length > 1));
    const uniqueRatio = words.length ? unique.size / words.length : 0;
    const poeticScore = words.length ? unique.size / Math.sqrt(words.length) : 0;
    const rsvpMs = g.rsvp_at ? Date.parse(g.rsvp_at) : NaN;
    return { g: safeGuest(g), msg, wordCount: words.length, emojis, exclamations, uniqueRatio, poeticScore, rsvpMs };
  });

  const totalWords = stats.reduce((s, x) => s + x.wordCount, 0);
  const longest  = stats.reduce((a, b) => (b.wordCount > a.wordCount ? b : a));
  const shortest = stats.reduce((a, b) => (b.wordCount < a.wordCount ? b : a));

  // ── Awards ──
  const awards = {};
  const bestExclaim = stats.reduce((a, b) => (b.exclamations > a.exclamations ? b : a));
  if (bestExclaim.exclamations > 0) {
    awards.mostEnthusiastic = { guest: bestExclaim.g, value: bestExclaim.exclamations, label: `exclamation mark${bestExclaim.exclamations !== 1 ? 's' : ''}` };
  }
  const bestEmoji = stats.reduce((a, b) => (b.emojis > a.emojis ? b : a));
  if (bestEmoji.emojis > 0) {
    awards.mostEmoji = { guest: bestEmoji.g, value: bestEmoji.emojis, label: `emoji${bestEmoji.emojis !== 1 ? 's' : ''}` };
  }
  awards.mostWords = { guest: longest.g, value: longest.wordCount, label: `word${longest.wordCount !== 1 ? 's' : ''}` };
  if (shortest.g.id !== longest.g.id) {
    awards.fewestWords = { guest: shortest.g, value: shortest.wordCount, label: `word${shortest.wordCount !== 1 ? 's' : ''}` };
  }
  const poeticCandidates = stats.filter((x) => x.wordCount >= 5);
  if (poeticCandidates.length > 0) {
    const best = poeticCandidates.reduce((a, b) => (b.poeticScore > a.poeticScore ? b : a));
    awards.mostPoetic = { guest: best.g, value: Math.round(best.uniqueRatio * 100), label: '% unique words' };
  }

  // Speed awards (#121): earliest and latest RSVP timestamps among wishers
  const timed = stats.filter((x) => Number.isFinite(x.rsvpMs));
  if (timed.length > 0) {
    const earliest = timed.reduce((a, b) => (b.rsvpMs < a.rsvpMs ? b : a));
    awards.firstToWish = {
      guest: earliest.g,
      value: formatShortDate(earliest.g.rsvp_at) || 'First',
      label: 'earliest wish sent',
    };
    if (timed.length >= 2) {
      const latest = timed.reduce((a, b) => (b.rsvpMs > a.rsvpMs ? b : a));
      if (latest.g.id !== earliest.g.id) {
        awards.lastToWish = {
          guest: latest.g,
          value: formatShortDate(latest.g.rsvp_at) || 'Latest',
          label: 'just in time',
        };
      }
    }
  }

  // ── Sides (bride vs groom) ──
  const makeSide = (party) => {
    const sideGuests   = attendingGuests.filter((g) => g.party === party);
    const sideWishers  = wishers.filter((g) => g.party === party);
    const sideAttendingWishers = sideGuests.filter(
      (g) => !excludedGuests.has(g.id) && (g.rsvp_message || '').trim().length > 0
    );
    const words  = sideWishers.reduce((s, g) => s + msgWords((g.rsvp_message || '').trim()).length, 0);
    const emojis = sideWishers.reduce((s, g) => s + msgEmojis(g.rsvp_message || '').length, 0);
    return {
      total:             sideGuests.length,
      wishers:           sideWishers.length,
      avgWords:          sideWishers.length ? Math.round(words / sideWishers.length) : 0,
      emojiCount:        emojis,
      participationRate: sideGuests.length ? Math.round((sideAttendingWishers.length / sideGuests.length) * 100) : 0,
      avgEmojis:         sideWishers.length ? Number((emojis / sideWishers.length).toFixed(1)) : 0,
    };
  };
  const sides = { bride: makeSide('bride'), groom: makeSide('groom') };

  // ── Chattiest Crew (#121) ──
  const crewMap = new Map();
  for (const s of stats) {
    const key = crewKeyFor(s.g);
    if (!key) continue;
    const entry = crewMap.get(key) || { key, label: CREW_LABELS[key] || key, count: 0, words: 0, emojis: 0 };
    entry.count++;
    entry.words += s.wordCount;
    entry.emojis += s.emojis;
    crewMap.set(key, entry);
  }
  const crewStats = [...crewMap.values()]
    .map((c) => ({
      key: c.key,
      label: c.label,
      count: c.count,
      avgWords: Math.round(c.words / c.count),
      avgEmojis: Number((c.emojis / c.count).toFixed(1)),
    }))
    .sort((a, b) => b.avgWords - a.avgWords || b.count - a.count)
    .slice(0, 6);

  // ── Personality clusters ──
  const clusters = {
    essayists:   stats.filter((x) => x.wordCount >= 40).length,
    brief:       stats.filter((x) => x.wordCount < 10).length,
    emojiLovers: stats.filter((x) => x.emojis >= 2).length,
    shouty:      stats.filter((x) => x.exclamations >= 2).length,
  };

  // ── Emoji stats ──
  const allEmojis = [];
  for (const g of wishers) {
    allEmojis.push(...msgEmojis(g.rsvp_message || ''));
  }
  const emojiFreq = new Map();
  for (const e of allEmojis) emojiFreq.set(e, (emojiFreq.get(e) || 0) + 1);
  const topEmojiRanking = [...emojiFreq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([emoji, count]) => ({ emoji, count }));
  const topEmoji = topEmojiRanking[0] ?? null;

  // ── Most common opening word ──
  const openings = wishers.map((g) => {
    const first = msgWords(g.rsvp_message || '')[0] || '';
    return normalizeWord(first);
  }).filter((w) => w.length >= 2 && !STOP_WORDS.has(w) && !excludedWordSet.has(w) && (/\P{ASCII}/u.test(w) || w.length >= 3));

  const openingFreq = new Map();
  for (const w of openings) openingFreq.set(w, (openingFreq.get(w) || 0) + 1);
  const topOpeningEntry = [...openingFreq.entries()].sort((a, b) => b[1] - a[1])[0];
  const topOpeningWord = topOpeningEntry && topOpeningEntry[1] >= 2
    ? { word: topOpeningEntry[0], count: topOpeningEntry[1] }
    : null;

  // ── Pinned spotlight wishes (#120) & all wishes wall ──
  const allWishes = stats.map((s) => s.g);
  const wishById = new Map(allWishes.map((w) => [w.id, w]));
  const pinnedWishes = Array.isArray(pinnedGuestIds)
    ? [...new Set(pinnedGuestIds)].map((id) => wishById.get(id)).filter(Boolean).slice(0, MAX_PINNED_WISHES)
    : [];

  return {
    totalGuests,
    totalWishes:       wishers.length,
    totalWords,
    avgLength:         Math.round(totalWords / wishers.length),
    participationRate: totalGuests > 0 ? Math.min(1, attendingWisherCount / totalGuests) : 0,
    longestWish:       { guest: longest.g,  message: longest.msg,  wordCount: longest.wordCount  },
    shortestWish:      { guest: shortest.g, message: shortest.msg, wordCount: shortest.wordCount },
    topWords,
    awards,
    silentGuests:      pickSilentGuests(),
    eligibleSilentGuests,
    allWishes,
    pinnedWishes,
    crewStats,
    sides,
    clusters,
    totalEmojis:       allEmojis.length,
    topEmoji,
    topEmojiRanking,
    topOpeningWord,
    novelPages:        Math.round(totalWords / 250),
  };
}
