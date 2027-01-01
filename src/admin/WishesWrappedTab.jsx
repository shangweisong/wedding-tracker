import { useState, useMemo, useEffect, useCallback } from 'react';
import { ArrowCounterClockwise, BookOpen, DeviceMobile, DiceFive, Monitor, Sparkle } from '@phosphor-icons/react';
import {
  computeWrapped,
  AWARD_DEFS,
  MAX_PINNED_WISHES,
  truncateQuote,
} from './wishesWrapped.js';
import { downloadWrappedPng } from './drawWrappedCard.js';
import { supabase, isDemoMode } from '../lib/supabase.js';
import { coupleName } from '../lib/coupleName.js';
import './WishesWrappedTab.css';

// Slide definitions — check(data, extra) returns true when the slide has applicable data
const SLIDE_TOGGLES = [
  { key: 'participation', label: 'Participation',   check: () => true },
  { key: 'silence',       label: 'Hall of Silence', check: (d) => (d.silentGuests?.length ?? 0) > 0 },
  { key: 'numbers',       label: 'By the Numbers',  check: () => true },
  { key: 'sides',         label: 'Bride vs Groom',  check: (d) => d.sides?.bride?.total > 0 && d.sides?.groom?.total > 0 },
  { key: 'crew',          label: 'Chattiest Crew',  check: (d) => (d.crewStats?.length ?? 0) >= 2 },
  { key: 'clusters',      label: 'Personalities',   check: (d) => d.totalWishes >= 3 },
  { key: 'words',         label: 'Word Cloud',       check: (d) => (d.topWords?.length ?? 0) >= 3 },
  { key: 'emoji',         label: 'Emoji Report',    check: (d) => (d.totalEmojis ?? 0) > 0 },
  { key: 'aiSummary',     label: 'AI Vibe Summary', check: (_d, ai) => !!ai?.headline },
  { key: 'spotlight',     label: 'Pinned Spotlight', check: (d) => (d.pinnedWishes?.length ?? 0) > 0 },
  { key: 'awards',        label: 'Award Slides',    check: (d) => Object.keys(d.awards).length > 0 },
  { key: 'wall',          label: 'Wall of Wishes',  check: (d) => (d.allWishes?.length ?? 0) >= 2 },
];

const SPEED_OPTIONS = [
  { label: 'Fast',    value: 0.7 },
  { label: 'Normal',  value: 1 },
  { label: 'Relaxed', value: 1.4 },
];

function randomSampleIds(list, max = 3) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, max).map((g) => g.id);
}

export default function WishesWrappedTab({ guests, wedding }) {
  const [generated, setGenerated]               = useState(false);
  const [theme, setTheme]                       = useState('elegant');
  const [speedMultiplier, setSpeedMultiplier]   = useState(1);
  const [includeDeclined, setIncludeDeclined]   = useState(false);
  const [excludedGuestIds, setExcludedGuestIds] = useState(() => new Set());
  const [excludedWords, setExcludedWords]       = useState(() => new Set());
  const [pinnedGuestIds, setPinnedGuestIds]     = useState([]);
  const [hallOfSilenceIds, setHallOfSilenceIds] = useState(null);
  const [enabledSlides, setEnabledSlides]       = useState(() => new Set());
  const [enabledAwards, setEnabledAwards]       = useState(() => new Set(AWARD_DEFS.map((a) => a.key)));
  const [aiSummary, setAiSummary]               = useState(null);
  const [aiLoading, setAiLoading]               = useState(false);
  const [aiError, setAiError]                   = useState('');
  const [exporting, setExporting]               = useState('');

  // Primary guests only (#38 plus-ones never get a well-wishes input).
  const primaryGuests = useMemo(
    () => guests.filter((g) => !g.primary_guest_id),
    [guests],
  );

  const declinedWithWishes = useMemo(
    () => primaryGuests.filter((g) => g.rsvp_status === 'declined' && (g.rsvp_message || '').trim().length > 0),
    [primaryGuests],
  );

  const rawWishers = useMemo(() => {
    const pool = includeDeclined
      ? primaryGuests.filter((g) => g.rsvp_status === 'confirmed' || g.rsvp_status === 'declined')
      : primaryGuests.filter((g) => g.rsvp_status === 'confirmed');
    return pool.filter((g) => (g.rsvp_message || '').trim().length > 0);
  }, [primaryGuests, includeDeclined]);

  const wrappedData = useMemo(() => {
    if (!generated) return null;
    return computeWrapped(primaryGuests, {
      includeDeclined,
      excludedGuestIds,
      excludedWords,
      hallOfSilenceIds,
      pinnedGuestIds,
    });
  }, [generated, primaryGuests, includeDeclined, excludedGuestIds, excludedWords, hallOfSilenceIds, pinnedGuestIds]);

  const writeSession = useCallback((data) => {
    if (!data) return;
    try {
      localStorage.setItem('wishesWrappedSession', JSON.stringify({
        wrapped: data,
        wedding: wedding ?? null,
        theme,
        speedMultiplier,
        aiSummary,
        enabledSlides: [...enabledSlides],
        enabledAwards: [...enabledAwards],
      }));
    } catch { /* private mode / quota */ }
  }, [wedding, theme, speedMultiplier, aiSummary, enabledSlides, enabledAwards]);

  // Live cross-tab sync (#122): whenever curation, theme, slides, or speed
  // changes after Generate, update localStorage so an open projector tab
  // reflects edits immediately via its `storage` listener.
  useEffect(() => {
    if (generated && wrappedData) {
      writeSession(wrappedData);
    }
  }, [generated, wrappedData, writeSession]);

  const generate = () => {
    const fresh = computeWrapped(primaryGuests, {
      includeDeclined,
      excludedGuestIds,
      excludedWords,
      pinnedGuestIds,
    });
    const pickedSilent = randomSampleIds(fresh.eligibleSilentGuests, 3);
    setHallOfSilenceIds(pickedSilent);
    setGenerated(true);
    const nextData = { ...fresh, silentGuests: fresh.eligibleSilentGuests.filter((g) => pickedSilent.includes(g.id)) };
    setEnabledSlides(new Set(SLIDE_TOGGLES.filter((s) => s.check(nextData, aiSummary)).map((s) => s.key)));
    setEnabledAwards(new Set(Object.keys(fresh.awards)));
  };

  const rerollSilence = () => {
    if (!wrappedData) return;
    setHallOfSilenceIds(randomSampleIds(wrappedData.eligibleSilentGuests, 3));
  };

  const removeSilent = (id) => {
    setHallOfSilenceIds((prev) => (prev || wrappedData?.silentGuests.map((g) => g.id) || []).filter((x) => x !== id));
  };

  const addSilent = (id) => {
    if (!id) return;
    setHallOfSilenceIds((prev) => {
      const base = prev || wrappedData?.silentGuests.map((g) => g.id) || [];
      return base.includes(id) ? base : [...base, id];
    });
  };

  const toggleSlide = (key) => {
    setEnabledSlides((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const toggleAward = (key) => {
    setEnabledAwards((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const toggleExcludeGuest = (id) => {
    setExcludedGuestIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
    setPinnedGuestIds((prev) => prev.filter((x) => x !== id));
  };

  const togglePinGuest = (id) => {
    setPinnedGuestIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= MAX_PINNED_WISHES) return prev;
      return [...prev, id];
    });
    setEnabledSlides((prev) => {
      const next = new Set(prev);
      next.add('spotlight');
      return next;
    });
  };

  const hideWord = (word) => {
    setExcludedWords((prev) => new Set([...prev, word]));
  };

  const restoreWord = (word) => {
    setExcludedWords((prev) => {
      const next = new Set(prev);
      next.delete(word);
      return next;
    });
  };

  const generateAiSummary = async () => {
    if (!wrappedData?.allWishes?.length || aiLoading) return;
    setAiLoading(true);
    setAiError('');
    if (isDemoMode) {
      await new Promise((r) => setTimeout(r, 450));
      setAiSummary({
        headline: 'Pure Joy & Endless Adventures',
        vibe: 'Your guests cannot stop talking about your warmth, laughter, and how effortlessly happy you make everyone around you.',
        themes: ['Lifetime of laughter', 'Food & celebration', 'Unstoppable love'],
      });
      setEnabledSlides((prev) => new Set([...prev, 'aiSummary']));
      setAiLoading(false);
      return;
    }
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      const resp = await fetch('/api/summarize-wishes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          wishes: wrappedData.allWishes.map((w) => w.rsvp_message),
          coupleNames: coupleName(wedding, { fallback: 'the couple' }),
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json.summary) {
        setAiError(json.error || 'Could not generate AI summary');
      } else {
        setAiSummary(json.summary);
        setEnabledSlides((prev) => new Set([...prev, 'aiSummary']));
      }
    } catch {
      setAiError('Network error — could not reach AI summary endpoint');
    } finally {
      setAiLoading(false);
    }
  };

  const handleDownloadPng = async (format) => {
    if (!wrappedData || exporting) return;
    setExporting(format);
    try {
      await downloadWrappedPng({ wrapped: wrappedData, wedding, theme, aiSummary, format });
    } finally {
      setExporting('');
    }
  };

  if (rawWishers.length === 0 && declinedWithWishes.length === 0) {
    return (
      <div className="content">
        <div className="empty">
          <div className="empty-icon">💌</div>
          <div className="empty-text">No messages yet</div>
          <div className="empty-sub">
            Once guests RSVP with well wishes, they&apos;ll appear here for Wishes Wrapped.
          </div>
        </div>
      </div>
    );
  }

  const pct = wrappedData ? Math.round((wrappedData.participationRate ?? 0) * 100) : null;
  const currentSilentIds = new Set((wrappedData?.silentGuests || []).map((g) => g.id));
  const addableSilent = (wrappedData?.eligibleSilentGuests || []).filter((g) => !currentSilentIds.has(g.id));

  return (
    <div className="content">
      {/* Header */}
      <div className="wwt-header">
        <div>
          <h2 className="wwt-title">Wedding Wishes Wrapped</h2>
          <p className="wwt-subtitle">
            {rawWishers.length} guest{rawWishers.length !== 1 ? 's' : ''} left well wishes
            {excludedGuestIds.size > 0 && ` · ${excludedGuestIds.size} hidden`}
            {pinnedGuestIds.length > 0 && ` · ${pinnedGuestIds.length} pinned`}
          </p>
        </div>
        <div className="wwt-actions">
          <button className="btn btn-outline" onClick={generate}>
            {generated ? <><ArrowCounterClockwise aria-hidden="true" /> Re-roll & Reset</> : <><Sparkle aria-hidden="true" /> Generate Wrapped</>}
          </button>
          {wrappedData && (
            // Links, not window.open: blockers can stop a tab opened by script without a word.
            <a className="btn btn-gold" href="/wishes-wrapped" target="_blank" rel="noopener noreferrer" onClick={() => writeSession(wrappedData)}>
              ▶ Open Presentation
            </a>
          )}
        </div>
      </div>

      {/* Opt-in declined wishes toggle (#118) */}
      {declinedWithWishes.length > 0 && (
        <div className="wwt-card" style={{ padding: '12px 18px' }}>
          <label className="wwt-declined-toggle">
            <input
              type="checkbox"
              checked={includeDeclined}
              onChange={(e) => setIncludeDeclined(e.target.checked)}
              style={{ accentColor: 'var(--gold)' }}
            />
            <span>
              Include {declinedWithWishes.length} wish{declinedWithWishes.length !== 1 ? 'es' : ''} from guests who couldn&apos;t attend
              <span> (kept out of Hall of Silence &amp; attendance %)</span>
            </span>
          </label>
        </div>
      )}

      {/* Pre-generate placeholder */}
      {!wrappedData ? (
        <div className="wwt-placeholder">
          <div style={{ fontSize: '40px', marginBottom: '14px' }}><Sparkle aria-hidden="true" /></div>
          <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: '20px', marginBottom: '8px' }}>
            Ready to generate your Wrapped
          </div>
          <div style={{ fontSize: '13px' }}>
            Click &ldquo;Generate Wrapped&rdquo; to analyse {rawWishers.length} guest {rawWishers.length === 1 ? 'message' : 'messages'}
          </div>
        </div>
      ) : (
        <>
          {/* Theme & Playback Speed */}
          <div className="wwt-card">
            <div className="wwt-row" style={{ justifyContent: 'space-between' }}>
              <div className="wwt-row">
                <span className="wwt-label">Theme</span>
                {[
                  { key: 'elegant',  label: 'Elegant',        desc: 'Dark gold · timeless' },
                  { key: 'vibrant',  label: 'Vibrant',        desc: 'Bold gradients · Spotify-style' },
                  { key: 'midnight', label: 'Midnight Bloom', desc: 'Cold navy · blush rose' },
                ].map(({ key, label, desc }) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={theme === key}
                    className={`wwt-theme-btn ${theme === key ? 'active' : ''}`}
                    onClick={() => setTheme(key)}
                  >
                    {label}
                    <span className="wwt-theme-desc">{desc}</span>
                  </button>
                ))}
              </div>
              <div className="wwt-row">
                <span className="wwt-label">Auto-advance</span>
                {SPEED_OPTIONS.map(({ label, value }) => (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={speedMultiplier === value}
                    className={`wwt-mini-btn ${speedMultiplier === value ? 'active' : ''}`}
                    onClick={() => setSpeedMultiplier(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Slide selection */}
          <div className="wwt-card">
            <div className="wwt-card-head">
              <span className="wwt-label">Slides to present (live-syncs to open projector tab)</span>
              <div className="wwt-row" style={{ gap: '6px' }}>
                <button
                  type="button"
                  className="wwt-mini-btn"
                  onClick={() => setEnabledSlides(new Set(SLIDE_TOGGLES.filter((s) => s.check(wrappedData, aiSummary)).map((s) => s.key)))}
                >
                  All
                </button>
                <button
                  type="button"
                  className="wwt-mini-btn"
                  onClick={() => setEnabledSlides(new Set())}
                >
                  None
                </button>
              </div>
            </div>
            <div className="wwt-row" style={{ gap: '8px' }}>
              {SLIDE_TOGGLES.map(({ key, label, check }) => {
                if (!check(wrappedData, aiSummary)) return null;
                const enabled = enabledSlides.has(key);
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={enabled}
                    className={`wwt-pill ${enabled ? 'active' : ''}`}
                    onClick={() => toggleSlide(key)}
                  >
                    <span style={{ fontSize: '10px' }}>{enabled ? '✓' : '○'}</span>
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Stats strip */}
          <div className="wwt-stats-grid">
            {[
              { icon: '💬', value: wrappedData.totalWishes,                 label: 'Wishes' },
              { icon: '📊', value: `${pct}%`,                               label: 'Participation' },
              { icon: '📝', value: wrappedData.totalWords.toLocaleString(), label: 'Total words' },
              { icon: '✍️', value: wrappedData.avgLength,                   label: 'Avg. length' },
              { icon: '🏆', value: Object.keys(wrappedData.awards).filter((k) => enabledAwards.has(k)).length, label: 'Awards' },
            ].map(({ icon, value, label }) => (
              <div key={label} className="wwt-stat">
                <div style={{ fontSize: '24px', marginBottom: '4px' }}>{icon}</div>
                <div className="wwt-stat-val">{value}</div>
                <div className="wwt-label" style={{ marginTop: '2px' }}>{label}</div>
              </div>
            ))}
          </div>

          {/* Fun fact chips + Keepsake Export bar (#122) */}
          <div className="wwt-card" style={{ padding: '14px 18px' }}>
            <div className="wwt-row" style={{ justifyContent: 'space-between' }}>
              <div className="wwt-row" style={{ gap: '8px' }}>
                {wrappedData.totalEmojis > 0 && (
                  <span className="wwt-chip">{wrappedData.topEmoji?.emoji} top emoji · {wrappedData.totalEmojis} sent</span>
                )}
                {wrappedData.topOpeningWord && (
                  <span className="wwt-chip">💬 {wrappedData.topOpeningWord.count}× opened with &ldquo;{wrappedData.topOpeningWord.word}&rdquo;</span>
                )}
                {wrappedData.sides?.bride?.total > 0 && wrappedData.sides?.groom?.total > 0 && (
                  <span className="wwt-chip">💐 {wrappedData.sides.bride.participationRate}% vs 🤵 {wrappedData.sides.groom.participationRate}%</span>
                )}
              </div>
              <div className="wwt-row" style={{ gap: '6px' }}>
                <span className="wwt-label">Export</span>
                <button className="wwt-mini-btn" disabled={!!exporting} onClick={() => handleDownloadPng('story')}>
                  {exporting === 'story' ? 'Drawing…' : <><DeviceMobile aria-hidden="true" /> Story PNG (9:16)</>}
                </button>
                <button className="wwt-mini-btn" disabled={!!exporting} onClick={() => handleDownloadPng('slide')}>
                  {exporting === 'slide' ? 'Drawing…' : <><Monitor aria-hidden="true" /> Slide PNG (16:9)</>}
                </button>
                <a className="wwt-mini-btn" href="/wishes-keepsake" target="_blank" rel="noopener noreferrer" onClick={() => writeSession(wrappedData)}>
                  <BookOpen aria-hidden="true" /> Keepsake PDF
                </a>
              </div>
            </div>
          </div>

          {/* Optional AI Vibe Summary (#121) */}
          <div className="wwt-card">
            <div className="wwt-card-head">
              <span className="wwt-label">AI Couple Vibe Summary (optional · generated once, saved in session)</span>
              <div className="wwt-row" style={{ gap: '6px' }}>
                {aiSummary && (
                  <button className="wwt-mini-btn danger" onClick={() => setAiSummary(null)}>Clear</button>
                )}
                <button className="wwt-mini-btn active" disabled={aiLoading || wrappedData.totalWishes === 0} onClick={generateAiSummary}>
                  {aiLoading ? 'Generating…' : aiSummary ? <><ArrowCounterClockwise aria-hidden="true" /> Regenerate AI Vibe</> : <><Sparkle aria-hidden="true" /> Generate AI Vibe</>}
                </button>
              </div>
            </div>
            {aiError && <div style={{ fontSize: '12px', color: 'var(--red)', marginBottom: '8px' }}>{aiError}</div>}
            {aiSummary ? (
              <div className="wwt-ai-box">
                <div className="wwt-ai-headline">{aiSummary.headline}</div>
                <div className="wwt-ai-vibe">{aiSummary.vibe}</div>
                <div className="wwt-row" style={{ gap: '6px' }}>
                  {(aiSummary.themes || []).map((th) => (
                    <span key={th} className="wwt-chip">{th}</span>
                  ))}
                </div>
              </div>
            ) : (
              <div style={{ fontSize: '12px', color: 'var(--brown)', opacity: 0.8 }}>
                Synthesize all curated wishes into a Spotify-Wrapped-style headline and 3 recurring themes using your configured AI provider.
              </div>
            )}
          </div>

          {/* Pre-show Award Winners preview + individual toggles (#118) */}
          {Object.keys(wrappedData.awards).length > 0 && (
            <div className="wwt-card">
              <div className="wwt-card-head">
                <span className="wwt-label">Award Winners Preview (click any card to include/exclude)</span>
              </div>
              <div className="wwt-awards-grid">
                {AWARD_DEFS.map(({ key, icon, title }) => {
                  const award = wrappedData.awards[key];
                  if (!award) return null;
                  const on = enabledAwards.has(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={on}
                      className={`wwt-award-item ${on ? '' : 'off'}`}
                      onClick={() => toggleAward(key)}
                    >
                      <div className="wwt-award-top">
                        <span>{icon} {title}</span>
                        <span className="wwt-award-status">{on ? '✓ Shown' : '○ Hidden'}</span>
                      </div>
                      <div className="wwt-award-winner">{award.guest.name}</div>
                      <div style={{ fontSize: '12px', color: 'var(--gold-dark)' }}>
                        {award.value} {award.label}
                      </div>
                      <div className="wwt-award-quote">
                        &ldquo;{truncateQuote(award.guest.rsvp_message, 90)}&rdquo;
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Hall of Silence curation (#118) */}
          {wrappedData.eligibleSilentGuests.length > 0 && (
            <div className="wwt-card">
              <div className="wwt-card-head">
                <span className="wwt-label">Hall of Silence Preview (family excluded automatically)</span>
                <div className="wwt-row" style={{ gap: '8px' }}>
                  {addableSilent.length > 0 && (
                    <select
                      className="wwt-select"
                      value=""
                      onChange={(e) => addSilent(e.target.value)}
                      aria-label="Add guest to Hall of Silence"
                    >
                      <option value="">+ Pick guest…</option>
                      {addableSilent.map((g) => (
                        <option key={g.id} value={g.id}>{g.name}</option>
                      ))}
                    </select>
                  )}
                  <button className="wwt-mini-btn" onClick={rerollSilence}><DiceFive aria-hidden="true" /> Re-roll</button>
                </div>
              </div>
              {wrappedData.silentGuests.length === 0 ? (
                <div style={{ fontSize: '12px', color: 'var(--brown)', opacity: 0.8 }}>
                  No guests selected — pick someone above or click Re-roll.
                </div>
              ) : (
                <div className="wwt-row" style={{ gap: '8px' }}>
                  {wrappedData.silentGuests.map((g) => (
                    <span key={g.id} className="wwt-silence-pill">
                      {g.name}
                      <button type="button" onClick={() => removeSilent(g.id)} title="Remove from Hall of Silence">×</button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Top words moderation (#118) */}
          {(wrappedData.topWords.length > 0 || excludedWords.size > 0) && (
            <div className="wwt-card">
              <div className="wwt-card-head">
                <span className="wwt-label">Top Words (click a word to hide it from the cloud)</span>
              </div>
              <div className="wwt-row" style={{ gap: '8px' }}>
                {wrappedData.topWords.slice(0, 18).map(({ word, count }) => (
                  <button
                    key={word}
                    type="button"
                    className="wwt-word-btn"
                    style={{ fontSize: `${Math.max(12, Math.min(20, 10 + count * 2))}px` }}
                    onClick={() => hideWord(word)}
                    title={`Hide "${word}" from Word Cloud`}
                  >
                    {word}
                    <span style={{ fontSize: '10px', opacity: 0.55, fontFamily: "'DM Sans', sans-serif" }}>{count} ×</span>
                  </button>
                ))}
              </div>
              {excludedWords.size > 0 && (
                <div className="wwt-row" style={{ gap: '6px', marginTop: '12px' }}>
                  <span className="wwt-label">Hidden:</span>
                  {[...excludedWords].map((w) => (
                    <button key={w} className="wwt-mini-btn" onClick={() => restoreWord(w)} title="Restore word">
                      + {w}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Messages list with Pin (Spotlight #120) & Hide (#118) controls */}
          <div className="wwt-card" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="wwt-card-head" style={{ padding: '14px 20px', margin: 0, borderBottom: '1px solid rgba(201,168,76,0.1)' }}>
              <span className="wwt-label">
                All Messages ({rawWishers.length}) · ★ Pin up to {MAX_PINNED_WISHES} for Spotlight slides
              </span>
            </div>
            <div style={{ maxHeight: '420px', overflowY: 'auto' }}>
              {rawWishers.map((g) => {
                const isExcluded = excludedGuestIds.has(g.id);
                const isPinned = pinnedGuestIds.includes(g.id);
                return (
                  <div key={g.id} className={`wwt-msg-row ${isExcluded ? 'excluded' : ''}`}>
                    <div className="wwt-msg-author">
                      {g.name}
                      {g.rsvp_status === 'declined' && (
                        <div style={{ fontSize: '10px', opacity: 0.6, fontWeight: 400 }}>Not attending</div>
                      )}
                    </div>
                    <div className="wwt-msg-body">&ldquo;{g.rsvp_message}&rdquo;</div>
                    <div className="wwt-msg-actions">
                      {!isExcluded && (
                        <button
                          type="button"
                          className={`wwt-mini-btn ${isPinned ? 'active' : ''}`}
                          disabled={!isPinned && pinnedGuestIds.length >= MAX_PINNED_WISHES}
                          onClick={() => togglePinGuest(g.id)}
                          title={isPinned ? 'Remove from Spotlight' : 'Pin as Spotlight slide'}
                        >
                          {isPinned ? '★ Pinned' : '☆ Pin'}
                        </button>
                      )}
                      <button
                        type="button"
                        className={`wwt-mini-btn ${isExcluded ? '' : 'danger'}`}
                        onClick={() => toggleExcludeGuest(g.id)}
                        title={isExcluded ? 'Restore message' : 'Hide from presentation'}
                      >
                        {isExcluded ? 'Restore' : 'Hide'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
