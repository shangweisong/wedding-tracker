import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { coupleName, partyOrder } from '../lib/coupleName.js';
import { participationComment, isSlideEnabled, truncateQuote } from '../admin/wishesWrapped.js';
import { ArrowLeft, ArrowRight, Play, Pause, CornersOut, CornersIn, Sparkle } from '@phosphor-icons/react';
import "./WishesWrappedPage.css";

// ─── Vibrant gradient backgrounds (one per slide type) ────────────────────────
const VBG = {
  title:       'linear-gradient(135deg, #150025 0%, #4a0060 50%, #b5007f 100%)',
  participate: 'linear-gradient(135deg, #0a1628 0%, #1e3a5f 50%, #1e40af 100%)',
  numbers:     'linear-gradient(135deg, #001a12 0%, #003822 50%, #065f46 100%)',
  sides:       'linear-gradient(135deg, #1a0a2e 0%, #4a1060 50%, #6d28d9 100%)',
  clusters:    'linear-gradient(135deg, #1a0a00 0%, #7c2d12 50%, #c2410c 100%)',
  words:       'linear-gradient(135deg, #0c1445 0%, #1e1b4b 50%, #4338ca 100%)',
  emoji:       'linear-gradient(135deg, #0f172a 0%, #164e63 50%, #0e7490 100%)',
  awards: [
    'linear-gradient(135deg, #1a1000 0%, #713f12 50%, #b45309 100%)',
    'linear-gradient(135deg, #0a1628 0%, #0c4a6e 50%, #0369a1 100%)',
    'linear-gradient(135deg, #001a00 0%, #14532d 50%, #166534 100%)',
    'linear-gradient(135deg, #1a0028 0%, #581c87 50%, #7e22ce 100%)',
    'linear-gradient(135deg, #1a0a00 0%, #7f1d1d 50%, #dc2626 100%)',
  ],
  silence:     'linear-gradient(135deg, #0f0f0f 0%, #3b0a0a 50%, #7f1d1d 100%)',
  thanks:      'linear-gradient(135deg, #2d0a1e 0%, #831843 50%, #be185d 100%)',
};

const VIBRANT_WORD_COLORS = ['#f9a8d4', '#c4b5fd', '#6ee7b7', '#7dd3fc', '#fbbf24', '#f87171'];

// ─── SLIDE COMPONENTS ────────────────────────────────────────────────────────

function TitleSlide({ wedding, totalWishes, bg }) {
  const names = coupleName(wedding) || null;
  return (
    <div className="ww-slide" style={bg ? { background: bg } : {}}>
      <Sparkle size={52} color="var(--ww-accent)" weight="light" style={{ marginBottom: 20, opacity: 0.85 }} />
      <div className="ww-slide-label">Your Wedding</div>
      <div className="ww-slide-title">
        Wedding Wishes<br />Wrapped
      </div>
      {names && <div className="ww-slide-subtitle">{names}</div>}
      <div className="ww-slide-meta">
        {totalWishes} heartfelt {totalWishes === 1 ? 'message' : 'messages'} from your guests
      </div>
    </div>
  );
}

function ParticipationSlide({ totalWishes, totalGuests, participationRate, topOpeningWord, bg }) {
  const pct   = Math.round((participationRate ?? 0) * 100);
  const comment = participationComment(participationRate ?? 0, totalWishes);
  const silent  = totalGuests - totalWishes;

  return (
    <div className="ww-slide" style={bg ? { background: bg } : {}}>
      <div className="ww-slide-label">Who Left Well Wishes</div>

      {/* Fraction */}
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '14px', lineHeight: 1, marginBottom: '8px' }}>
        <span className="ww-number-value" style={{ fontSize: 'clamp(80px, 14vw, 140px)' }}>
          {totalWishes}
        </span>
        <span style={{
          fontFamily: "'DM Sans', sans-serif",
          fontSize: 'clamp(18px, 3vw, 34px)',
          color: 'var(--ww-muted)',
          paddingBottom: 'clamp(12px, 2vw, 22px)',
        }}>
          / {totalGuests} guests
        </span>
      </div>

      {/* Percentage */}
      <div className="ww-slide-title" style={{ fontSize: 'clamp(60px, 10vw, 110px)', marginBottom: '20px' }}>
        {pct}%
      </div>

      {/* Witty comment */}
      <div style={{
        fontFamily: "'Cormorant Garamond', serif",
        fontSize: 'clamp(20px, 2.8vw, 32px)',
        color: 'var(--ww-accent)', fontStyle: 'italic',
        marginBottom: silent > 0 ? '20px' : '0',
      }}>
        {comment}
      </div>

      {silent > 0 && (
        <div className="ww-slide-meta">
          {silent} guest{silent !== 1 ? 's' : ''} came but said nothing 🤐
        </div>
      )}

      {topOpeningWord && (
        <div className="ww-slide-meta" style={{ marginTop: '16px' }}>
          {topOpeningWord.count} guests opened with "{topOpeningWord.word}"
        </div>
      )}
    </div>
  );
}

function SilenceSlide({ silentGuests, bg }) {
  return (
    <div className="ww-slide" style={bg ? { background: bg } : {}}>
      <div className="ww-slide-emoji">🤐</div>
      <div className="ww-slide-label">Hall of Silence</div>
      <div className="ww-slide-title" style={{ fontSize: 'clamp(28px, 4.5vw, 56px)', marginBottom: '10px' }}>
        These guests came,<br />ate the food, and...
      </div>
      <div className="ww-slide-subtitle" style={{ fontStyle: 'normal', marginBottom: '36px' }}>
        said absolutely nothing
      </div>

      <div style={{ display: 'flex', gap: '18px', flexWrap: 'wrap', justifyContent: 'center', marginBottom: '40px' }}>
        {silentGuests.map((g, i) => (
          <div key={g.id ?? i} style={{
            background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: '10px', padding: '12px 22px',
            fontFamily: "'Cormorant Garamond', serif",
            fontSize: 'clamp(18px, 2.8vw, 34px)',
            color: 'var(--ww-muted)', lineHeight: 1.2,
          }}>
            {g.name}
          </div>
        ))}
      </div>

      <div style={{
        fontFamily: "'DM Sans', sans-serif",
        fontSize: 'clamp(15px, 1.8vw, 20px)',
        color: 'var(--ww-accent)', letterSpacing: '0.05em',
      }}>
        🎤 MC — time to give them the mic!
      </div>
    </div>
  );
}

function NumbersSlide({ totalWishes, totalWords, avgLength, novelPages, bg }) {
  return (
    <div className="ww-slide" style={bg ? { background: bg } : {}}>
      <div className="ww-slide-label">By the Numbers</div>
      <div className="ww-slide-subtitle" style={{ fontStyle: 'normal', marginBottom: '36px' }}>
        Your guests really showed up in words
      </div>
      <div className="ww-numbers">
        {[
          { icon: '💬', value: totalWishes,                  label: 'Wishes written' },
          { icon: '📝', value: totalWords.toLocaleString(),  label: 'Total words' },
          { icon: '✍️', value: avgLength,                    label: 'Words on average' },
        ].map(({ icon, value, label }) => (
          <div key={label} className="ww-number-card">
            <div className="ww-number-icon">{icon}</div>
            <div className="ww-number-value">{value}</div>
            <div className="ww-number-label">{label}</div>
          </div>
        ))}
      </div>
      {novelPages >= 1 && (
        <div className="ww-slide-meta" style={{ marginTop: '28px' }}>
          That's {novelPages} page{novelPages !== 1 ? 's' : ''} of a novel — your love story continues 📖
        </div>
      )}
    </div>
  );
}

const SIDE_META = {
  bride: { label: 'Bride', emoji: '💐', nameKey: 'bride_name' },
  groom: { label: 'Groom', emoji: '🤵', nameKey: 'groom_name' },
};

function SideVsSideSlide({ sides, wedding, bg }) {
  // Which side reads on the left follows the couple's chosen name order; the
  // underlying `sides` keys stay bride/groom.
  const [leftKey, rightKey] = partyOrder(wedding);
  const meta = (key) => ({
    ...SIDE_META[key],
    name: wedding?.[SIDE_META[key].nameKey] || SIDE_META[key].label,
  });
  const left = meta(leftKey), right = meta(rightKey);
  const ls = sides[leftKey], rs = sides[rightKey];
  const lRate = ls.participationRate ?? (ls.total ? Math.round((ls.wishers / ls.total) * 100) : 0);
  const rRate = rs.participationRate ?? (rs.total ? Math.round((rs.wishers / rs.total) * 100) : 0);
  const lAvgEmojis = ls.avgEmojis ?? (ls.wishers ? Number((ls.emojiCount / ls.wishers).toFixed(1)) : 0);
  const rAvgEmojis = rs.avgEmojis ?? (rs.wishers ? Number((rs.emojiCount / rs.wishers).toFixed(1)) : 0);

  // Compare normalized rates so a side with more invited guests doesn't win by headcount alone.
  const rows = [
    { label: 'Wrote a Wish', l: lRate,       r: rRate,       lDisp: `${lRate}%`,     rDisp: `${rRate}%` },
    { label: 'Avg Words',    l: ls.avgWords, r: rs.avgWords, lDisp: ls.avgWords,     rDisp: rs.avgWords },
    { label: 'Avg Emojis',   l: lAvgEmojis,  r: rAvgEmojis,  lDisp: lAvgEmojis,      rDisp: rAvgEmojis },
  ];

  let leftWins = 0, rightWins = 0;
  for (const row of rows) {
    if (row.l > row.r) leftWins++;
    else if (row.r > row.l) rightWins++;
  }

  const verdict = leftWins > rightWins
    ? `${left.emoji} ${left.name}'s side wins ${leftWins}:${rightWins}`
    : rightWins > leftWins
    ? `${right.emoji} ${right.name}'s side wins ${rightWins}:${leftWins}`
    : 'Love wins on both sides 💝';

  const nameStyle = {
    fontFamily: "'Cormorant Garamond', serif",
    fontSize: 'clamp(20px, 3.2vw, 36px)',
    color: 'var(--ww-text)',
    paddingBottom: '16px',
  };
  const divider = <div style={{ height: '1px', background: 'var(--ww-border)', margin: '4px 0 16px' }} />;

  return (
    <div className="ww-slide" style={bg ? { background: bg } : {}}>
      <div className="ww-slide-label">{left.label}&apos;s Side vs {right.label}&apos;s Side</div>

      <div style={{ width: '100%', maxWidth: '640px', marginTop: '8px' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'flex-end', marginBottom: '4px' }}>
          <div style={{ ...nameStyle, flex: 1, textAlign: 'right' }}>{left.emoji} {left.name}</div>
          <div style={{ flex: '0 0 100px' }} />
          <div style={{ ...nameStyle, flex: 1, textAlign: 'left' }}>{right.emoji} {right.name}</div>
        </div>

        {divider}

        {rows.map(({ label, l, r, lDisp, rDisp }) => {
          const lWins = l > r, rWins = r > l;
          return (
            <div key={label} style={{ display: 'flex', alignItems: 'center', marginBottom: '14px' }}>
              <div style={{
                flex: 1, textAlign: 'right',
                fontFamily: "'Cormorant Garamond', serif",
                fontSize: 'clamp(36px, 6vw, 68px)',
                lineHeight: 1.05,
                color: lWins ? 'var(--ww-text)' : 'var(--ww-muted)',
                fontWeight: lWins ? 600 : 300,
              }}>{lDisp}</div>
              <div style={{
                flex: '0 0 100px', textAlign: 'center',
                fontFamily: "'DM Sans', sans-serif",
                fontSize: 'clamp(9px, 1.1vw, 12px)',
                textTransform: 'uppercase', letterSpacing: '0.1em',
                color: 'var(--ww-muted)', lineHeight: 1.3,
              }}>{label}</div>
              <div style={{
                flex: 1,
                fontFamily: "'Cormorant Garamond', serif",
                fontSize: 'clamp(36px, 6vw, 68px)',
                lineHeight: 1.05,
                color: rWins ? 'var(--ww-text)' : 'var(--ww-muted)',
                fontWeight: rWins ? 600 : 300,
              }}>{rDisp}</div>
            </div>
          );
        })}

        {divider}
      </div>

      <div className="ww-slide-subtitle" style={{ fontStyle: 'normal', marginBottom: 0 }}>{verdict}</div>
    </div>
  );
}

function ClustersSlide({ clusters, bg }) {
  const items = [
    { icon: '✍️', label: 'The Essayists',  desc: '40+ words',       count: clusters.essayists },
    { icon: '💬', label: 'Brief & Sweet',  desc: 'Under 10 words',  count: clusters.brief },
    { icon: '😄', label: 'Emoji People',   desc: '2+ emojis',       count: clusters.emojiLovers },
    { icon: '🎉', label: 'The Loud Ones',  desc: '2+ exclamations', count: clusters.shouty },
  ];

  return (
    <div className="ww-slide" style={bg ? { background: bg } : {}}>
      <div className="ww-slide-label">Guest Personality Report</div>
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)',
        gap: '16px', width: '100%', maxWidth: '620px', marginTop: '16px',
      }}>
        {items.map(({ icon, label, desc, count }) => (
          <div key={label} style={{
            background: 'var(--ww-card)', border: '1px solid var(--ww-border)',
            borderRadius: '16px', padding: '26px 20px',
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px',
          }}>
            <div style={{ fontSize: '36px', lineHeight: 1 }}>{icon}</div>
            <div className="ww-number-value" style={{ fontSize: 'clamp(38px, 6.5vw, 70px)' }}>{count}</div>
            <div style={{
              fontFamily: "'DM Sans', sans-serif", fontSize: '13px',
              color: 'var(--ww-accent)', fontWeight: 600, textAlign: 'center',
            }}>{label}</div>
            <div style={{
              fontFamily: "'DM Sans', sans-serif", fontSize: '11px',
              color: 'var(--ww-muted)', textTransform: 'uppercase', letterSpacing: '0.08em',
            }}>{desc}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function WordCloudSlide({ topWords, vibrant, bg }) {
  const maxCount = topWords[0]?.count || 1;
  const minCount = topWords[topWords.length - 1]?.count || 1;

  // Deterministic display order — stable between renders
  const ordered = useMemo(() => (
    [...topWords].sort((a, b) => {
      const ha = (a.word.charCodeAt(0) * 7 + a.word.length * 3) % 29;
      const hb = (b.word.charCodeAt(0) * 7 + b.word.length * 3) % 29;
      return ha - hb;
    })
  ), [topWords]);

  const scale = (count) => {
    if (maxCount === minCount) return 32;
    return Math.round(14 + ((count - minCount) / (maxCount - minCount)) * 52);
  };
  const opacity = (count) => {
    const ratio = (count - minCount) / Math.max(maxCount - minCount, 1);
    return 0.45 + ratio * 0.55;
  };

  return (
    <div className="ww-slide" style={bg ? { background: bg } : {}}>
      <div className="ww-slide-label">Most Mentioned Words</div>
      <div className="ww-slide-subtitle" style={{ fontStyle: 'normal', marginBottom: '32px' }}>
        The words your guests kept coming back to
      </div>
      <div className="ww-word-cloud">
        {ordered.map(({ word, count }, i) => (
          <span
            key={word}
            className="ww-word"
            style={{
              '--i':     i,
              fontSize:  `${scale(count)}px`,
              opacity:   vibrant ? undefined : opacity(count),
              color:     vibrant ? VIBRANT_WORD_COLORS[i % VIBRANT_WORD_COLORS.length] : undefined,
            }}
          >
            {word}
          </span>
        ))}
      </div>
    </div>
  );
}

function EmojiSlide({ topEmoji, topEmojiRanking, totalEmojis, bg }) {
  return (
    <div className="ww-slide" style={bg ? { background: bg } : {}}>
      <div className="ww-slide-label">The Emoji Report</div>

      <div style={{ fontSize: 'clamp(80px, 16vw, 150px)', lineHeight: 1, marginBottom: '16px' }}>
        {topEmoji.emoji}
      </div>

      <div className="ww-slide-subtitle" style={{ fontStyle: 'normal', marginBottom: '8px' }}>
        sent {topEmoji.count} {topEmoji.count === 1 ? 'time' : 'times'} — your most loved emoji
      </div>

      <div className="ww-slide-meta" style={{ marginBottom: '28px' }}>
        {totalEmojis} emojis across all messages
      </div>

      {topEmojiRanking.length > 1 && (
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
          {topEmojiRanking.map(({ emoji, count }) => (
            <div key={emoji} style={{
              background: 'var(--ww-card)', border: '1px solid var(--ww-border)',
              borderRadius: '12px', padding: '10px 16px',
              display: 'flex', alignItems: 'center', gap: '8px',
            }}>
              <span style={{ fontSize: '26px', lineHeight: 1 }}>{emoji}</span>
              <span style={{
                fontFamily: "'DM Sans', sans-serif", fontSize: '16px',
                color: 'var(--ww-accent)', fontWeight: 600,
              }}>×{count}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AwardSlide({ icon, title, award, bg }) {
  const preview = truncateQuote(award.guest.rsvp_message || '', 340);
  const longQuote = preview.length > 180;
  return (
    <div className="ww-slide" style={bg ? { background: bg } : {}}>
      <div className="ww-slide-emoji">{icon}</div>
      <div className="ww-award-badge">{title}</div>
      <div className="ww-award-name">{award.guest.name}</div>
      {preview && (
        <div
          className="ww-award-quote"
          style={longQuote ? { fontSize: 'clamp(15px, 1.8vw, 22px)', lineHeight: 1.6 } : undefined}
        >
          {preview}
        </div>
      )}
      <div className="ww-award-stat">{award.value} {award.label}</div>
    </div>
  );
}

function ThankYouSlide({ wedding, bg }) {
  const names = coupleName(wedding) || null;
  const date = wedding?.wedding_date
    ? new Date(wedding.wedding_date + 'T00:00:00').toLocaleDateString('en-SG', {
        day: 'numeric', month: 'long', year: 'numeric',
      })
    : null;
  return (
    <div className="ww-slide" style={bg ? { background: bg } : {}}>
      <div className="ww-heart">♡</div>
      <div className="ww-thanks-from">From everyone who loves you</div>
      {names && <div className="ww-thanks-names">{names}</div>}
      {date && <div className="ww-thanks-date">{date}</div>}
      <div className="ww-thanks-closer">Thank you for being part of our story</div>
    </div>
  );
}

// ─── SLIDE BUILDER ───────────────────────────────────────────────────────────

const AWARD_DEFS = [
  { key: 'mostWords',        icon: '✍️',  title: 'Most Words Written' },
  { key: 'mostEnthusiastic', icon: '🎉',  title: 'Most Enthusiastic' },
  { key: 'mostEmoji',        icon: '😄',  title: 'Emoji Champion' },
  { key: 'mostPoetic',       icon: '🌸',  title: 'Most Poetic' },
  { key: 'fewestWords',      icon: '💌',  title: 'Keeping It Short & Sweet' },
];

// enabledSlides is a Set of slide keys, or null for legacy sessions (all on).
// An explicit empty Set (user clicked "None") hides all toggleable slides.
function buildSlides(data, wedding, theme, enabledSlides) {
  const isVibrant = theme === 'vibrant';
  const vbg = (key) => isVibrant ? (VBG[key] ?? null) : null;
  const on = (key) => isSlideEnabled(enabledSlides, key);

  const slides = [
    <TitleSlide key="title" wedding={wedding} totalWishes={data.totalWishes} bg={vbg('title')} />,
  ];

  if (on('participation')) {
    slides.push(
      <ParticipationSlide
        key="participation"
        totalWishes={data.totalWishes}
        totalGuests={data.totalGuests ?? 0}
        participationRate={data.participationRate ?? 0}
        topOpeningWord={data.topOpeningWord ?? null}
        bg={vbg('participate')}
      />
    );
  }

  // Hall of Silence — after participation for narrative flow
  if (on('silence') && (data.silentGuests?.length ?? 0) > 0) {
    slides.push(
      <SilenceSlide key="silence" silentGuests={data.silentGuests} bg={vbg('silence')} />
    );
  }

  if (on('numbers')) {
    slides.push(
      <NumbersSlide
        key="numbers"
        totalWishes={data.totalWishes}
        totalWords={data.totalWords}
        avgLength={data.avgLength}
        novelPages={data.novelPages ?? 0}
        bg={vbg('numbers')}
      />
    );
  }

  if (on('sides') && data.sides?.bride?.total > 0 && data.sides?.groom?.total > 0) {
    slides.push(<SideVsSideSlide key="sides" sides={data.sides} wedding={wedding} bg={vbg('sides')} />);
  }

  if (on('clusters') && data.totalWishes >= 3 && data.clusters) {
    slides.push(<ClustersSlide key="clusters" clusters={data.clusters} bg={vbg('clusters')} />);
  }

  if (on('words') && data.topWords.length >= 3) {
    slides.push(<WordCloudSlide key="words" topWords={data.topWords} vibrant={isVibrant} bg={vbg('words')} />);
  }

  if (on('emoji') && (data.totalEmojis ?? 0) > 0 && data.topEmoji) {
    slides.push(
      <EmojiSlide
        key="emoji"
        topEmoji={data.topEmoji}
        topEmojiRanking={data.topEmojiRanking ?? [data.topEmoji]}
        totalEmojis={data.totalEmojis}
        bg={vbg('emoji')}
      />
    );
  }

  if (on('awards')) {
    AWARD_DEFS.forEach(({ key, icon, title }, i) => {
      if (data.awards[key]) {
        slides.push(
          <AwardSlide
            key={key}
            icon={icon}
            title={title}
            award={data.awards[key]}
            bg={isVibrant ? VBG.awards[i % VBG.awards.length] : null}
          />
        );
      }
    });
  }

  slides.push(<ThankYouSlide key="thanks" wedding={wedding} bg={vbg('thanks')} />);
  return slides;
}

// ─── MAIN PAGE ───────────────────────────────────────────────────────────────

export default function WishesWrappedPage() {
  // Read localStorage once at mount via lazy initializer — avoids cascading setState calls in effects.
  const [session] = useState(() => {
    try {
      const raw = localStorage.getItem('wishesWrappedSession');
      if (raw) return JSON.parse(raw);
    } catch { /* malformed — show no-data screen */ }
    return null;
  });

  const data         = session?.wrapped  ?? null;
  const wedding      = session?.wedding  ?? null;
  const pageTheme    = session?.theme    ?? 'elegant';
  const enabledSlides = useMemo(
    () => (Array.isArray(session?.enabledSlides) ? new Set(session.enabledSlides) : null),
    [session],
  );

  const [idx, setIdx]           = useState(0);
  const [exiting, setExiting]   = useState(false);
  const [autoPlay, setAutoPlay] = useState(false);
  const [isFullscreen, setFs]   = useState(false);
  const exitTimer               = useRef(null);

  useEffect(() => { document.title = 'Wedding Wishes Wrapped'; }, []);

  useEffect(() => {
    const bg = pageTheme === 'vibrant' ? '#000000' : pageTheme === 'midnight' ? '#06080f' : '#1a1208';
    const prev = { overflow: document.body.style.overflow, bg: document.body.style.background };
    document.body.style.overflow = 'hidden';
    document.body.style.background = bg;
    return () => {
      document.body.style.overflow = prev.overflow;
      document.body.style.background = prev.bg;
    };
  }, [pageTheme]);

  const slides = useMemo(
    () => (data ? buildSlides(data, wedding, pageTheme, enabledSlides) : []),
    [data, wedding, pageTheme, enabledSlides],
  );

  const navigateTo = useCallback((target) => {
    if (exitTimer.current || target === idx || target < 0 || target >= slides.length) return;
    setExiting(true);
    exitTimer.current = setTimeout(() => {
      setIdx(target);
      setExiting(false);
      exitTimer.current = null;
    }, 150);
  }, [idx, slides.length]);

  const prev = useCallback(() => navigateTo(idx - 1), [navigateTo, idx]);
  const next = useCallback(() => navigateTo(idx + 1), [navigateTo, idx]);

  useEffect(() => {
    const handler = (e) => {
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); prev(); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [next, prev]);

  // Reset the 8s countdown on every slide change so manual navigation stays in
  // sync with the top progress bar, and stop cleanly at the final slide.
  useEffect(() => {
    if (!autoPlay || !slides.length) return;
    const timer = setTimeout(() => {
      if (idx >= slides.length - 1) {
        setAutoPlay(false);
      } else {
        navigateTo(idx + 1);
      }
    }, 8000);
    return () => clearTimeout(timer);
  }, [autoPlay, idx, slides.length, navigateTo]);

  useEffect(() => () => { if (exitTimer.current) clearTimeout(exitTimer.current); }, []);

  useEffect(() => {
    const handler = () => setFs(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  const toggleFs = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  };

  if (!data) {
    return (
      <>
        <div className="ww-no-data">
          <Sparkle size={48} color="var(--ww-accent)" weight="light" style={{ opacity: 0.6, marginBottom: 8 }} />
          <div className="ww-nd-title">No data found</div>
          <div className="ww-nd-sub">
            Open the <strong>Wishes Wrapped</strong> tab in the admin panel,
            click <em>Generate Wrapped</em>, then click <em>Open Presentation</em>.
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <div
        className={`ww-page${pageTheme === 'vibrant' ? ' vibrant' : pageTheme === 'midnight' ? ' midnight' : ''}`}
        onClick={(e) => {
          if (e.target.closest?.('.ww-controls')) return;
          if (e.clientX < window.innerWidth / 2) prev(); else next();
        }}
      >
        <div className="ww-progress">
          {slides.map((_, i) => (
            <div key={i} className="ww-progress-seg">
              {i < idx && <div className="ww-progress-fill ww-fill-done" />}
              {i === idx && autoPlay && <div className="ww-progress-fill ww-fill-active" />}
              {i === idx && !autoPlay && <div className="ww-progress-fill ww-fill-static" />}
            </div>
          ))}
        </div>

        <div className={`ww-slide-wrapper${exiting ? ' ww-exiting' : ''}`}>
          {slides[idx] ?? null}
        </div>

        <div className="ww-controls">
          <button className="ww-btn" onClick={prev} disabled={idx === 0} title="Previous (←)">
            <ArrowLeft size={15} />
          </button>
          <span className="ww-counter">{idx + 1} / {slides.length}</span>
          <button className="ww-btn" onClick={next} disabled={idx === slides.length - 1} title="Next (→)">
            <ArrowRight size={15} />
          </button>
          <div className="ww-sep" />
          <button
            className={`ww-btn ${autoPlay ? 'active' : ''}`}
            onClick={() => setAutoPlay(v => !v)}
            title={autoPlay ? 'Pause' : 'Auto-advance (8s)'}
          >
            {autoPlay ? <Pause size={14} weight="fill" /> : <Play size={14} weight="fill" />}
          </button>
          <button className="ww-btn" onClick={toggleFs} title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}>
            {isFullscreen ? <CornersIn size={15} /> : <CornersOut size={15} />}
          </button>
        </div>
      </div>
    </>
  );
}
