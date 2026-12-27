import { describe, it, expect } from 'vitest';
import {
  computeWrapped,
  participationComment,
  isSlideEnabled,
  truncateQuote,
  slideDurationMs,
  buildKeepsakeHtml,
} from './wishesWrapped.js';

const g = (name, msg, party, extra = {}) => ({ id: name, name, rsvp_message: msg, party: party ?? null, ...extra });

describe('computeWrapped', () => {
  it('returns empty state for no guests', () => {
    const r = computeWrapped([]);
    expect(r.totalWishes).toBe(0);
    expect(r.totalWords).toBe(0);
    expect(r.topWords).toHaveLength(0);
  });

  it('ignores guests with empty or null messages', () => {
    expect(computeWrapped([g('A', ''), g('B', null), g('C', '   ')])).toMatchObject({ totalWishes: 0 });
  });

  it('counts only non-empty messages', () => {
    const r = computeWrapped([g('A', 'hello'), g('B', ''), g('C', 'world')]);
    expect(r.totalWishes).toBe(2);
  });

  it('counts total raw words (not stop-word filtered)', () => {
    const r = computeWrapped([g('A', 'hello world'), g('B', 'the quick brown fox')]);
    expect(r.totalWords).toBe(6);
  });

  it('filters stop words from word cloud', () => {
    const r = computeWrapped([g('A', 'the and is love'), g('B', 'love you both')]);
    expect(r.topWords[0].word).toBe('love');
    expect(r.topWords[0].count).toBe(2);
  });

  it('computes average length rounded', () => {
    const r = computeWrapped([g('A', 'one two three four'), g('B', 'one two')]);
    expect(r.avgLength).toBe(3); // (4 + 2) / 2 = 3
  });

  it('awards most enthusiastic to highest ! count', () => {
    const r = computeWrapped([g('Calm', 'hello!'), g('Wild', 'yes!! amazing!!! wow!')]);
    expect(r.awards.mostEnthusiastic.guest.name).toBe('Wild');
    expect(r.awards.mostEnthusiastic.value).toBe(6); // yes!! (2) + amazing!!! (3) + wow! (1)
  });

  it('does not award mostEnthusiastic when nobody used !', () => {
    const r = computeWrapped([g('A', 'congrats'), g('B', 'lovely')]);
    expect(r.awards.mostEnthusiastic).toBeUndefined();
  });

  it('awards most words to longest message', () => {
    const r = computeWrapped([g('Short', 'hi there'), g('Long', 'a b c d e f g h i j k l')]);
    expect(r.awards.mostWords.guest.name).toBe('Long');
  });

  it('skips fewestWords when it is the same person as mostWords', () => {
    const r = computeWrapped([g('Only', 'one message here')]);
    expect(r.awards.fewestWords).toBeUndefined();
  });

  it('awards fewestWords to different person than mostWords', () => {
    const r = computeWrapped([g('Verbose', 'a very long message with many words in it indeed'), g('Terse', 'hi')]);
    expect(r.awards.fewestWords.guest.name).toBe('Terse');
    expect(r.awards.mostWords.guest.name).toBe('Verbose');
  });

  it('does not award mostPoetic when no message has 5+ words', () => {
    const r = computeWrapped([g('A', 'hey'), g('B', 'congrats')]);
    expect(r.awards.mostPoetic).toBeUndefined();
  });

  it('awards mostPoetic to highest unique-word ratio among 5+ word messages', () => {
    const r = computeWrapped([
      g('Repetitive', 'love love love love love'),
      g('Varied', 'wishing you joy peace happiness laughter'),
    ]);
    expect(r.awards.mostPoetic.guest.name).toBe('Varied');
  });

  // ── New stats ─────────────────────────────────────────────────────────────

  it('includes totalGuests regardless of message presence', () => {
    const r = computeWrapped([g('A', 'hello'), g('B', ''), g('C', null)]);
    expect(r.totalGuests).toBe(3);
  });

  it('computes participationRate correctly', () => {
    const r = computeWrapped([g('A', 'hello'), g('B', ''), g('C', 'world'), g('D', null)]);
    expect(r.totalWishes).toBe(2);
    expect(r.totalGuests).toBe(4);
    expect(r.participationRate).toBeCloseTo(0.5);
  });

  it('returns participationRate 0 for empty guest list', () => {
    expect(computeWrapped([]).participationRate).toBe(0);
  });

  it('counts bride and groom sides separately', () => {
    const r = computeWrapped([
      g('Alice', 'lovely day', 'bride'),
      g('Bob',   'congrats',   'groom'),
      g('Carol', 'wonderful',  'bride'),
      g('Dave',  '',           'groom'),
    ]);
    expect(r.sides.bride.total).toBe(2);
    expect(r.sides.bride.wishers).toBe(2);
    expect(r.sides.groom.total).toBe(2);
    expect(r.sides.groom.wishers).toBe(1);
  });

  it('counts personality clusters', () => {
    const essay  = Array(40).fill('word').join(' ');
    const brief  = 'hi';
    // shouty: 14 words (> 10 so not "brief"), 4 exclamations
    const shouty = 'Wishing you both a lifetime of joy and happiness!! Love you to pieces amazing!!';
    // emojiLovers: 13 words, 2 emojis, 0 !
    const emojis = 'Congratulations to you both what an amazing beautiful wonderful happy day 🎉 🎊';
    const r = computeWrapped([
      g('A', essay),
      g('B', brief),
      g('C', shouty),
      g('D', emojis),
    ]);
    expect(r.clusters.essayists).toBe(1);
    expect(r.clusters.brief).toBe(1);
    expect(r.clusters.shouty).toBe(1);
    expect(r.clusters.emojiLovers).toBe(1);
  });

  it('counts total emojis and finds top emoji', () => {
    const r = computeWrapped([
      g('A', '🎉🎉 love'),
      g('B', '🎉 congrats'),
      g('C', '🎊 hooray'),
    ]);
    expect(r.totalEmojis).toBe(4);
    expect(r.topEmoji?.emoji).toBe('🎉');
    expect(r.topEmoji?.count).toBe(3);
  });

  it('returns topEmoji null when no emojis present', () => {
    const r = computeWrapped([g('A', 'hello world')]);
    expect(r.topEmoji).toBeNull();
    expect(r.totalEmojis).toBe(0);
  });

  it('finds topOpeningWord when 2+ guests share the same first word', () => {
    const r = computeWrapped([
      g('A', 'Congratulations on your big day'),
      g('B', 'Congratulations both of you'),
      g('C', 'Wishing you all the best'),
    ]);
    expect(r.topOpeningWord?.word).toBe('congratulations');
    expect(r.topOpeningWord?.count).toBe(2);
  });

  it('returns topOpeningWord null when no word is repeated', () => {
    const r = computeWrapped([
      g('A', 'Congratulations to you'),
      g('B', 'Wishing you happiness'),
    ]);
    expect(r.topOpeningWord).toBeNull();
  });

  it('computes novelPages from totalWords', () => {
    const words = Array(500).fill('word').join(' ');
    const r = computeWrapped([g('A', words)]);
    expect(r.novelPages).toBe(2); // 500 / 250
  });

  it('silentGuests returns at most 3 guests with no message', () => {
    const r = computeWrapped([
      g('A', 'hello'), g('B', ''), g('C', null), g('D', '   '), g('E', 'world'),
    ]);
    expect(r.silentGuests.length).toBeLessThanOrEqual(3);
    for (const s of r.silentGuests) {
      expect((s.rsvp_message || '').trim()).toBe('');
    }
  });

  it('silentGuests returns all silent guests when fewer than 3', () => {
    const r = computeWrapped([g('A', 'hello'), g('B', ''), g('C', 'world')]);
    expect(r.silentGuests).toHaveLength(1);
    expect(r.silentGuests[0].name).toBe('B');
  });

  it('silentGuests is empty when everyone wrote something', () => {
    const r = computeWrapped([g('A', 'hello'), g('B', 'world')]);
    expect(r.silentGuests).toHaveLength(0);
  });
});

describe('participationComment', () => {
  it('returns 100% message when all guests wrote', () => {
    expect(participationComment(1, 10)).toContain('Every');
  });

  it('returns food comment for zero wishers', () => {
    expect(participationComment(0, 0)).toContain('food');
  });

  it('returns positive message for high participation', () => {
    expect(participationComment(0.9, 9)).toContain('loved');
  });
});

describe('computeWrapped — high-priority bug regressions', () => {
  it('excludes plus-one child rows from totalGuests, participationRate, sides, and silentGuests', () => {
    const r = computeWrapped([
      g('Alice', 'So happy for you!', 'bride'),
      g('Alice PlusOne', '', 'bride', { primary_guest_id: 'Alice' }),
      g('Bob', 'Congrats!', 'groom'),
      g('Bob PlusOne', '', 'groom', { primary_guest_id: 'Bob' }),
    ]);
    expect(r.totalGuests).toBe(2);
    expect(r.totalWishes).toBe(2);
    expect(r.participationRate).toBe(1);
    expect(r.silentGuests).toHaveLength(0);
    expect(r.sides.bride.total).toBe(1);
    expect(r.sides.groom.total).toBe(1);
  });

  it('strips sensitive PII and financial fields from guest objects in output', () => {
    const sensitive = {
      angbao_amount: 888,
      notes: 'VIP donor',
      email: 'vip@example.com',
      phone: '+6591234567',
      rsvp_token: 'secret-token-123',
    };
    const r = computeWrapped([
      g('Alice', 'Wishing you endless joy!! 🎉', 'bride', sensitive),
      g('Bob', '', 'groom', sensitive),
    ]);
    for (const guestObj of [
      r.longestWish.guest,
      r.shortestWish.guest,
      r.awards.mostWords.guest,
      r.awards.mostEnthusiastic.guest,
      r.awards.mostEmoji.guest,
      r.silentGuests[0],
    ]) {
      expect(guestObj).not.toHaveProperty('angbao_amount');
      expect(guestObj).not.toHaveProperty('notes');
      expect(guestObj).not.toHaveProperty('email');
      expect(guestObj).not.toHaveProperty('phone');
      expect(guestObj).not.toHaveProperty('rsvp_token');
      expect(guestObj.name).toBeTruthy();
    }
  });

  it('counts and tokenizes CJK (Chinese) wishes accurately instead of treating them as 1 word or stripping them', () => {
    const r = computeWrapped([
      g('Wei', '新婚快乐，百年好合，永远幸福！'),
      g('Mei', '新婚快乐，白头偕老！！'),
    ]);
    // Must count multiple words per Chinese sentence, not 1 whitespace token.
    expect(r.totalWords).toBeGreaterThanOrEqual(6);
    expect(r.topWords.some((w) => w.word.includes('新婚') || w.word.includes('快乐'))).toBe(true);
    // Full-width exclamation marks (！) must count toward enthusiasm.
    expect(r.awards.mostEnthusiastic?.guest.name).toBe('Mei');
    expect(r.awards.mostEnthusiastic?.value).toBe(2);
  });

  it('filters common English contractions out of topWords', () => {
    const r = computeWrapped([
      g('A', "Can't wait! You're amazing and it's wonderful"),
      g('B', "We're so happy, don't stop smiling, you're wonderful"),
    ]);
    const words = r.topWords.map((w) => w.word);
    expect(words).not.toContain("can't");
    expect(words).not.toContain("you're");
    expect(words).not.toContain("it's");
    expect(words).not.toContain("we're");
    expect(words).not.toContain("don't");
    expect(words).toContain('wonderful');
  });

  it('keeps ZWJ and variation-selector emojis intact as single grapheme clusters', () => {
    const r = computeWrapped([
      g('A', 'Love you both 👩‍❤️‍👨 ❤️'),
      g('B', 'Best wishes ❤️'),
    ]);
    expect(r.totalEmojis).toBe(3);
    expect(r.topEmoji?.emoji).toBe('❤️');
    expect(r.topEmoji?.count).toBe(2);
    expect(r.topEmojiRanking.some((e) => e.emoji === '👩‍❤️‍👨')).toBe(true);
  });

  it('favors rich longer messages over trivial 5-word messages for mostPoetic', () => {
    const r = computeWrapped([
      g('Short', 'congrats happy wedding lovely day'),
      g('Poet', 'May every morning bring warm sunlight, gentle laughter, quiet grace, shared adventures, steadfast kindness, deep gratitude, joyful seasons, and enduring devotion throughout your marriage'),
    ]);
    expect(r.awards.mostPoetic.guest.name).toBe('Poet');
  });

  it('computes fair per-side participationRate and avgEmojis alongside raw counts', () => {
    const r = computeWrapped([
      g('B1', 'Love 🎉🎉', 'bride'),
      g('B2', '', 'bride'),
      g('B3', '', 'bride'),
      g('B4', '', 'bride'),
      g('G1', 'Congrats 🎉', 'groom'),
    ]);
    expect(r.sides.bride.participationRate).toBe(25);
    expect(r.sides.groom.participationRate).toBe(100);
    expect(r.sides.bride.avgEmojis).toBe(2);
    expect(r.sides.groom.avgEmojis).toBe(1);
  });
});

describe('isSlideEnabled', () => {
  it('treats null/undefined enabledSlides as all enabled (legacy back-compat)', () => {
    expect(isSlideEnabled(null, 'words')).toBe(true);
    expect(isSlideEnabled(undefined, 'awards')).toBe(true);
  });

  it('treats an explicit empty array or empty Set as ALL disabled (None selected)', () => {
    expect(isSlideEnabled([], 'words')).toBe(false);
    expect(isSlideEnabled(new Set(), 'participation')).toBe(false);
  });

  it('enables only keys present in a non-empty list/Set', () => {
    expect(isSlideEnabled(['words', 'emoji'], 'words')).toBe(true);
    expect(isSlideEnabled(['words', 'emoji'], 'awards')).toBe(false);
    expect(isSlideEnabled(new Set(['awards']), 'awards')).toBe(true);
  });
});

describe('truncateQuote', () => {
  it('returns short text unchanged', () => {
    expect(truncateQuote('Short wish', 280)).toBe('Short wish');
  });

  it('truncates on a word boundary instead of mid-word', () => {
    const text = 'Wishing you both a truly wonderful and unforgettable lifetime of happiness together';
    const out = truncateQuote(text, 40);
    expect(out.endsWith('…')).toBe(true);
    expect(out.length).toBeLessThanOrEqual(41);
    expect(out).not.toMatch(/unforgett…$/);
  });
});

describe('computeWrapped — Wave 3 curation, spotlight, speed & crew (#118, #120, #121)', () => {
  it('excludes moderated guests from wishes, awards, word cloud, and Hall of Silence', () => {
    const r = computeWrapped(
      [
        g('Alice', 'Awesome awesome awesome!!!', 'bride'),
        g('Bob', 'Warm congratulations to you both', 'groom'),
        g('Quiet', '', 'groom'),
      ],
      { excludedGuestIds: ['Alice'] },
    );
    expect(r.totalWishes).toBe(1);
    expect(r.allWishes.map((w) => w.name)).toEqual(['Bob']);
    expect(r.awards.mostEnthusiastic).toBeUndefined();
    expect(r.topWords.some((w) => w.word === 'awesome')).toBe(false);
    expect(r.silentGuests.map((s) => s.name)).toEqual(['Quiet']);
  });

  it('filters excludedWords out of topWords (case-insensitive)', () => {
    const r = computeWrapped(
      [
        g('A', 'congratulations forever joy'),
        g('B', 'congratulations forever love'),
      ],
      { excludedWords: ['Congratulations'] },
    );
    const words = r.topWords.map((w) => w.word);
    expect(words).not.toContain('congratulations');
    expect(words).toContain('forever');
  });

  it('optionally includes declined guest wishes without inflating attendance denominator or Hall of Silence', () => {
    const guests = [
      g('Attending', 'See you soon!', 'bride', { rsvp_status: 'confirmed' }),
      g('SilentAttending', '', 'bride', { rsvp_status: 'confirmed' }),
      g('Overseas', 'Sorry to miss it, wishing you endless joy!', 'groom', { rsvp_status: 'declined' }),
      g('SilentDeclined', '', 'groom', { rsvp_status: 'declined' }),
    ];
    const without = computeWrapped(guests, { includeDeclined: false });
    expect(without.totalGuests).toBe(2);
    expect(without.totalWishes).toBe(1);

    const withDeclined = computeWrapped(guests, { includeDeclined: true });
    expect(withDeclined.totalGuests).toBe(2);
    expect(withDeclined.totalWishes).toBe(2);
    expect(withDeclined.allWishes.map((w) => w.name)).toContain('Overseas');
    expect(withDeclined.silentGuests.map((s) => s.name)).toEqual(['SilentAttending']);
  });

  it('supports manual Hall of Silence selection and exposes eligibleSilentGuests', () => {
    const guests = [
      g('Wisher', 'Congrats!', 'bride'),
      g('S1', '', 'bride', { relationship_group: 'friends' }),
      g('S2', '', 'groom', { relationship_group: 'colleagues' }),
      g('Elder', '', 'bride', { relationship_group: 'family' }),
    ];
    const r = computeWrapped(guests, { hallOfSilenceIds: ['S2'] });
    expect(r.eligibleSilentGuests.map((s) => s.id).sort()).toEqual(['S1', 'S2']);
    expect(r.silentGuests.map((s) => s.id)).toEqual(['S2']);
  });

  it('builds pinnedWishes in requested order (capped at 6) and respects exclusions', () => {
    const guests = Array.from({ length: 8 }, (_, i) => g(`G${i}`, `Lovely wish number ${i}`, 'bride'));
    const r = computeWrapped(guests, {
      pinnedGuestIds: ['G5', 'G1', 'G2', 'G3', 'G4', 'G6', 'G7'],
      excludedGuestIds: ['G2'],
    });
    expect(r.pinnedWishes.map((w) => w.id)).toEqual(['G5', 'G1', 'G3', 'G4', 'G6', 'G7']);
  });

  it('awards firstToWish and lastToWish from rsvp_at timestamps', () => {
    const r = computeWrapped([
      g('Mid', 'Happy day', 'bride', { rsvp_at: '2026-08-10T10:00:00Z' }),
      g('Early', 'First here!', 'groom', { rsvp_at: '2026-06-01T08:00:00Z' }),
      g('Late', 'Just made it!', 'bride', { rsvp_at: '2026-10-30T23:00:00Z' }),
    ]);
    expect(r.awards.firstToWish?.guest.name).toBe('Early');
    expect(r.awards.lastToWish?.guest.name).toBe('Late');
  });

  it('computes Chattiest Crew stats grouped by friend_subgroup or relationship_group', () => {
    const r = computeWrapped([
      g('Uni1', 'One two three four five six seven eight', 'bride', { relationship_group: 'friends', friend_subgroup: 'university' }),
      g('Army1', 'Congrats bro!! 🎉🎉', 'groom', { relationship_group: 'friends', friend_subgroup: 'army' }),
      g('Fam1', 'Blessings always', 'bride', { relationship_group: 'family' }),
    ]);
    expect(r.crewStats.length).toBe(3);
    expect(r.crewStats[0].key).toBe('university');
    expect(r.crewStats[0].label).toBe('University');
    expect(r.crewStats[0].avgWords).toBe(8);
  });
});

describe('slideDurationMs & buildKeepsakeHtml (#122)', () => {
  it('scales slide duration by slide kind, quote length, and speed multiplier', () => {
    expect(slideDurationMs({ kind: 'title' }, 1)).toBe(6000);
    expect(slideDurationMs({ kind: 'award', textLength: 300 }, 1)).toBeGreaterThan(8000);
    expect(slideDurationMs({ kind: 'title' }, 0.5)).toBe(3000);
    expect(slideDurationMs({ kind: 'wall' }, 1)).toBeGreaterThanOrEqual(10000);
  });

  it('escapes HTML in keepsake guest names, wishes, and AI summary', () => {
    const wrapped = computeWrapped([
      g('<script>alert(1)</script>', 'Love & <b>joy</b>', 'bride'),
    ]);
    const html = buildKeepsakeHtml({
      wrapped,
      wedding: { bride_name: 'Mei', groom_name: 'Wei', wedding_date: '2026-12-12' },
      aiSummary: { headline: '<img onerror=x>', vibe: 'Warm & joyful', themes: ['<svg>'] },
    });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img onerror=x>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('Love &amp; &lt;b&gt;joy&lt;/b&gt;');
  });
});
