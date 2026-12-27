// Pure stats engine for Wedding Wishes Wrapped — no side effects, fully testable.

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

function tokenize(text) {
  return msgWords(text)
    .map(normalizeWord)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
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
    rsvp_message: g.rsvp_message ?? '',
  };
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
export function computeWrapped(guests) {
  // Plus-one child rows (#38) never get a well-wishes input on the RSVP form;
  // exclude them so they don't depress participation or land in Hall of Silence.
  const primaryGuests = guests.filter((g) => !g.primary_guest_id);
  const totalGuests = primaryGuests.length;
  const wishers = primaryGuests.filter((g) => (g.rsvp_message || '').trim().length > 0);

  const empty = {
    totalGuests, totalWishes: 0, totalWords: 0, avgLength: 0, participationRate: 0,
    longestWish: null, shortestWish: null, topWords: [], awards: {},
    silentGuests: [],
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
    for (const w of tokenize(g.rsvp_message)) {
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
    // Guiraud's Root-TTR (unique / sqrt(N)) balances vocabulary variety with
    // message richness so a 5-word note doesn't trivially beat a 40-word letter.
    const poeticScore = words.length ? unique.size / Math.sqrt(words.length) : 0;
    return { g: safeGuest(g), msg, wordCount: words.length, emojis, exclamations, uniqueRatio, poeticScore };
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

  // ── Sides (bride vs groom) ──
  const makeSide = (party) => {
    const sideGuests   = primaryGuests.filter((g) => g.party === party);
    const sideWishers  = sideGuests.filter((g) => (g.rsvp_message || '').trim().length > 0);
    const words  = sideWishers.reduce((s, g) => s + msgWords((g.rsvp_message || '').trim()).length, 0);
    const emojis = sideWishers.reduce((s, g) => s + msgEmojis(g.rsvp_message || '').length, 0);
    return {
      total:             sideGuests.length,
      wishers:           sideWishers.length,
      avgWords:          sideWishers.length ? Math.round(words / sideWishers.length) : 0,
      emojiCount:        emojis,
      participationRate: sideGuests.length ? Math.round((sideWishers.length / sideGuests.length) * 100) : 0,
      avgEmojis:         sideWishers.length ? Number((emojis / sideWishers.length).toFixed(1)) : 0,
    };
  };
  const sides = { bride: makeSide('bride'), groom: makeSide('groom') };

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
  }).filter((w) => w.length >= 2 && !STOP_WORDS.has(w) && (/\P{ASCII}/u.test(w) || w.length >= 3));

  const openingFreq = new Map();
  for (const w of openings) openingFreq.set(w, (openingFreq.get(w) || 0) + 1);
  const topOpeningEntry = [...openingFreq.entries()].sort((a, b) => b[1] - a[1])[0];
  const topOpeningWord = topOpeningEntry && topOpeningEntry[1] >= 2
    ? { word: topOpeningEntry[0], count: topOpeningEntry[1] }
    : null;

  // ── Hall of Silence — random sample of up to 3 guests who said nothing ──
  // Math.random() is intentional: different people called out each time Generate is clicked.
  // Family/relatives are excluded — no shaming the elders 😅
  const silent = primaryGuests
    .filter((g) => !(g.rsvp_message || '').trim() && g.relationship_group !== 'family')
    .map(safeGuest);
  const silentGuests = shuffled(silent).slice(0, 3);

  return {
    totalGuests,
    totalWishes:     wishers.length,
    totalWords,
    avgLength:       Math.round(totalWords / wishers.length),
    participationRate: totalGuests > 0 ? wishers.length / totalGuests : 0,
    longestWish:     { guest: longest.g,  message: longest.msg,  wordCount: longest.wordCount  },
    shortestWish:    { guest: shortest.g, message: shortest.msg, wordCount: shortest.wordCount },
    topWords,
    awards,
    silentGuests,
    sides,
    clusters,
    totalEmojis:     allEmojis.length,
    topEmoji,
    topEmojiRanking,
    topOpeningWord,
    novelPages:      Math.round(totalWords / 250),
  };
}
