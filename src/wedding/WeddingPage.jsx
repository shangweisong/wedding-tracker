import { useState, useEffect, useMemo } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { sb, isDemoMode } from "../lib/supabase.js";
import { LOCALES, useLocale } from "../i18n/index.jsx";
import { localizeWedding, TRANSLATABLE_FIELDS } from "../i18n/content.js";
import { localizeEvents } from "../lib/eventLocalize.js";
import { sanitizeThemeTokens, isCompleteThemeTokens, themeTokenStyle } from "../lib/themeTokens.js";
import { normalizeSectionPhotos } from "../lib/sectionPhotos.js";
import { normalizeFocalPoint } from "../lib/heroFocalPoint.js";
import { coupleName, coupleParts } from "../lib/coupleName.js";
import LanguageSwitcher from "../i18n/LanguageSwitcher.jsx";
import PhotowallSection from "./PhotowallSection.jsx";
import { Coffee, Diamond, ForkKnife, Wine, Camera, Confetti, CalendarBlank, MapPin, Train, Car, PersonSimpleWalk } from "@phosphor-icons/react";
import "./WeddingPage.css";

// Returns the meal type key based on HH:MM time string (24h).
// Brunch: 09:00–10:59 · Lunch: 11:00–16:59 · Dinner: everything else.
function getMealType(time) {
  if (!time) return "dinner";
  const [h] = time.split(":").map(Number);
  if (h >= 9 && h <= 10) return "brunch";
  if (h >= 11 && h <= 16) return "lunch";
  return "dinner";
}

// Maps a fun-fact id to the i18n key for its fallback question (used only when
// the couple didn't supply their own question text).
const FUN_QUESTION_KEYS = {
  how_met:     "wedding.funq.meet",
  proposal:    "wedding.funq.proposal",
  first_ily:   "wedding.funq.iloveyou",
  best_cook:   "wedding.funq.cook",
  funnier:     "wedding.funq.funnier",
  fiercer:     "wedding.funq.fiercer",
  best_memory: "wedding.funq.memory",
  first_date:  "wedding.funq.firstdate",
};

// Build-time kill switch for the guest photowall (#138) — default-on, same
// pattern as VITE_ENABLE_ANGBAO. The couple additionally opts in at runtime
// via the enable_photowall column (Wedding Setup).
const PHOTOWALL_ENABLED = import.meta.env.VITE_ENABLE_PHOTOWALL !== "false";

const DEMO_WEDDING = {
  bride_name: "Siew Yong",
  groom_name: "Wei Ming",
  name_order: "bride_first",
  wedding_date: "2026-12-27",
  venue_name: "The Grand Ballroom",
  venue_address: "123 Orchard Road, Singapore 238858",
  ceremony_time: "14:00",
  dinner_time: "19:00",
  tea_ceremony_time: "10:00",
  slug: "wei-ming-and-siew-yong",
  love_story: "We met at a mutual friend's birthday party in 2019. Wei Ming spilled a drink on Siew Yong's dress and offered to buy her dinner to apologise. She said yes, mostly for the free food. Five years later, here we are.",
  dress_code: "Smart Casual — think garden party chic!",
  hero_image_url: "",
  fun_qa: [
    { id: "who_proposed", answer: "Wei Ming proposed at Botanic Gardens, fumbling the ring box for a full 30 seconds while Siew Yong pretended not to notice." },
    { id: "best_cook",    answer: "Wei Ming cooks, Siew Yong eats. This is a system that works." },
    { id: "funnier",      answer: "Siew Yong tells the jokes. Wei Ming laughs at his own jokes." },
    { id: "fiercer",      answer: "100% Siew Yong. Wei Ming has never won an argument." },
  ],
  rsvp_deadline: "2026-10-31",
  is_published: true,
  meal_options: "Chicken,Fish,Vegetarian",
  getting_there: "By MRT: Alight at Orchard MRT (NS22 / TE14), take Exit B and walk 5 minutes along Orchard Road.\n\nBy car: Parking available at the hotel basement. Enter via Orchard Road. First 2 hours complimentary for wedding guests.\n\nDrop-off: Use the main hotel entrance on Orchard Road — our wedding team will be there to welcome you.",
  section_photos: {},
  enable_smart_rsvp: true,
  enable_photowall: true,
};

// Smart-RSVP event list for the demo page (#78). On a real deployment this comes
// from get_public_events; here it showcases the data-driven timeline.
const DEMO_EVENTS = [
  { id: "d1", name: "Tea Ceremony",   event_date: null, start_time: "10:00", location: "Family home",         requires_meal: false, requires_headcount: true, sort_order: 0, content_translations: {} },
  { id: "d2", name: "Solemnisation",  event_date: null, start_time: "14:00", location: "City Hall Chapel",    requires_meal: false, requires_headcount: true, sort_order: 1, content_translations: {} },
  { id: "d3", name: "Wedding Banquet", event_date: null, start_time: "19:00", location: "The Grand Ballroom", requires_meal: true,  requires_headcount: true, sort_order: 2, content_translations: {} },
];

function LeafIcon({ style }) {
  return (
    <svg viewBox="0 0 30 50" style={style} className="wp-leaf" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
      <path d="M15,3 C22,6 26,22 20,40 Q18,45 15,47 Q12,45 10,40 C4,22 8,6 15,3Z" fill="#3d6b2a" />
      <path d="M15,5 Q17,26 14,46" stroke="#2d5020" strokeWidth="0.9" fill="none" strokeLinecap="round" />
    </svg>
  );
}

const GARDEN_LEAVES = [
  { top: "20%",  left: "-20px",  rot: 15,   w: 74,  h: 122 },
  { top: "26%",  right: "-18px", rot: -150, w: 61,  h: 101 },
  { top: "37%",  left: "-16px",  rot: 40,   w: 51,  h: 85  },
  { top: "43%",  right: "-16px", rot: 175,  w: 80,  h: 133 },
  { top: "55%",  left: "-22px",  rot: -25,  w: 67,  h: 112 },
  { top: "61%",  right: "-14px", rot: 95,   w: 58,  h: 96  },
  { top: "70%",  left: "-14px",  rot: 130,  w: 48,  h: 80  },
  { top: "78%",  right: "-20px", rot: -70,  w: 70,  h: 117 },
  { top: "87%",  left: "-18px",  rot: 200,  w: 61,  h: 101 },
  { top: "93%",  right: "-16px", rot: 120,  w: 54,  h: 90  },
  { top: "48%",  left: "12px",   rot: 60,   w: 33,  h: 54  },
  { top: "66%",  right: "10px",  rot: -40,  w: 30,  h: 50  },
];

const ICON_COLOR = "var(--gold-dark)";
const ICON_SIZE = 22;

function WeddingTimelineIcon({ name }) {
  const s = String(name ?? "");
  if (/\btea\b|茶/i.test(s))                                                                return <Coffee    size={ICON_SIZE} color={ICON_COLOR} />;
  if (/solemn|\bregist|ceremony|church|vow|nikah|\brom\b|婚礼|证婚/i.test(s))              return <Diamond   size={ICON_SIZE} color={ICON_COLOR} />;
  if (/cocktail|drinks|aperitif/i.test(s))                                                  return <Wine      size={ICON_SIZE} color={ICON_COLOR} />;
  if (/banquet|dinner|lunch|brunch|reception|meal|dining|feast|宴/i.test(s))                return <ForkKnife size={ICON_SIZE} color={ICON_COLOR} />;
  if (/photo|gallery|shoot/i.test(s))                                                       return <Camera    size={ICON_SIZE} color={ICON_COLOR} />;
  if (/party|celebration|after.?party|dance/i.test(s))                                     return <Confetti  size={ICON_SIZE} color={ICON_COLOR} />;
  return <CalendarBlank size={ICON_SIZE} color={ICON_COLOR} />;
}

function GettingThereIcon({ text }) {
  if (/mrt|bus|train|transit/i.test(text))            return <Train              size={ICON_SIZE} color={ICON_COLOR} />;
  if (/car|park|drive|taxi|grab/i.test(text))         return <Car                size={ICON_SIZE} color={ICON_COLOR} />;
  if (/walk|drop.?off|entrance|arrive/i.test(text))   return <PersonSimpleWalk   size={ICON_SIZE} color={ICON_COLOR} />;
  return <MapPin size={ICON_SIZE} color={ICON_COLOR} />;
}

function heroGradient(t) {
  if (t === "garden")  return "linear-gradient(160deg, #1b3d13 0%, #0f2208 60%, #2a4a1c 100%)";
  if (t === "chinese") return "linear-gradient(160deg, #7a0a0a 0%, #5c0000 60%, #8b1515 100%)";
  return "linear-gradient(160deg, #2c2416 0%, #1a1008 60%, #3a2a10 100%)";
}

function heroBgColor(t) {
  if (t === "garden")  return "#0f2208";
  if (t === "chinese") return "#5c0000";
  return "#1a1008";
}

export default function WeddingPage() {
  const { t, locale } = useLocale();

  // Date/time formatters close over the active locale. en-GB keeps the
  // day→month order used by the original hardcoded English formatting.
  const dtLocale = locale === "zh-TW" ? "zh-TW" : "en-GB";

  function fmt12h(time) {
    if (!time) return "";
    const [hStr, mStr] = time.split(":");
    const d = new Date(2000, 0, 1, parseInt(hStr, 10), parseInt(mStr, 10));
    return new Intl.DateTimeFormat(dtLocale, {
      hour: "numeric", minute: "2-digit", hour12: true,
    }).format(d);
  }

  function formatLongDate(dateStr) {
    if (!dateStr) return "";
    const [y, m, d] = dateStr.split("-").map(Number);
    return new Intl.DateTimeFormat(dtLocale, {
      weekday: "long", day: "numeric", month: "long", year: "numeric",
    }).format(new Date(y, m - 1, d));
  }

  function formatShortDate(dateStr) {
    if (!dateStr) return "";
    const [y, m, d] = dateStr.split("-").map(Number);
    return new Intl.DateTimeFormat(dtLocale, {
      day: "numeric", month: "short", year: "numeric",
    }).format(new Date(y, m - 1, d));
  }

  const { slug } = useParams();
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");

  const [wedding, setWedding] = useState(null);
  const [events, setEvents]    = useState([]); // smart-RSVP event list (#78)
  const [loading, setLoading]  = useState(true);
  // Couple content in the active language (per-field fallback to English) — #53 Phase 2.
  const lw = localizeWedding(wedding, locale);

  // Only show locales where the couple has filled in at least one translated field (#77).
  // English is always available; others require ≥1 non-empty field or Q&A answer.
  const availableLocales = useMemo(() => {
    if (!wedding?.content_translations) return ["en"];
    const populated = ["en"];
    for (const code of Object.keys(LOCALES)) {
      if (code === "en") continue;
      const tr = wedding.content_translations[code];
      if (!tr || typeof tr !== "object") continue;
      const hasField = TRANSLATABLE_FIELDS.some(
        (f) => typeof tr[f] === "string" && tr[f].trim() !== ""
      );
      const hasQA =
        Array.isArray(tr.fun_qa) &&
        tr.fun_qa.some(
          (item) => typeof item?.answer === "string" && item.answer.trim() !== ""
        );
      if (hasField || hasQA) populated.push(code);
    }
    return populated;
  }, [wedding]);

  useEffect(() => {
    if (isDemoMode) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setWedding(DEMO_WEDDING);
      setEvents(DEMO_EVENTS);
      setLoading(false);
      return;
    }
    sb.rpc("get_public_wedding", { p_slug: slug })
      .then((rows) => {
        setWedding(Array.isArray(rows) && rows.length ? rows[0] : null);
      })
      .catch(() => setWedding(null))
      .finally(() => setLoading(false));
    // Smart-RSVP events (server returns [] unless enable_smart_rsvp is on).
    sb.rpc("get_public_events", { p_slug: slug })
      .then((rows) => setEvents(Array.isArray(rows) ? rows : []))
      .catch(() => setEvents([]));
  }, [slug]);

  useEffect(() => {
    const couple = coupleName(lw);
    if (couple) {
      document.title = t("wedding.docTitle", { couple });
    }
  }, [lw, t]);

  useEffect(() => {
    if (!wedding) return;
    const sections = document.querySelectorAll('.wp-section');
    const obs = new IntersectionObserver(
      (entries) => entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('wp-visible'); obs.unobserve(e.target); } }),
      { threshold: 0.08 }
    );
    sections.forEach(el => obs.observe(el));
    return () => obs.disconnect();
  }, [wedding]);

  const rsvpHref = token ? `/rsvp?token=${token}` : "/rsvp";

  const answeredQA = (() => {
    if (!lw?.fun_qa) return [];
    const qaArr = Array.isArray(lw.fun_qa) ? lw.fun_qa : [];
    return qaArr
      .map((item) => ({
        id: item.id,
        q: item.q || (FUN_QUESTION_KEYS[item.id] ? t(FUN_QUESTION_KEYS[item.id]) : ""),
        answer: item.answer || "",
      }))
      .filter((item) => item.answer && item.q);
  })();

  if (loading) {
    return (
      <>
        <div className="wp-loading" aria-live="polite" aria-label={t("wedding.loading")}>
          <div className="wp-loading-icon">✦</div>
        </div>
      </>
    );
  }

  if (!wedding) {
    return (
      <>
        <div className="wp-notfound">
          <div className="wp-notfound-title">{t("wedding.notFound.title")}</div>
          <div className="wp-notfound-sub">{t("wedding.notFound.body")}</div>
        </div>
      </>
    );
  }

  const { wedding_date, venue_name, venue_address,
          ceremony_time, dinner_time, tea_ceremony_time, love_story, dress_code,
          hero_image_url, rsvp_deadline, is_published, getting_there,
          theme: pageTheme = "minimal", theme_tokens } = lw;

  // Smart-RSVP timeline (#78): when enabled and events exist, render the couple's
  // event list (localized) instead of the three hardcoded slots. Falls back to the
  // legacy tea/solemnisation/meal slots otherwise.
  const smartEvents = wedding.enable_smart_rsvp ? localizeEvents(events, locale) : [];
  const useSmartTimeline = smartEvents.length > 0;

  // Hero focal point (#75). Layout preset, not translatable — read straight off
  // the wedding record and whitelist it before it reaches background-position.
  const heroFocalPoint = normalizeFocalPoint(wedding.hero_focal_point);

  // Optional photo galleries between sections (#71). Images are locale-shared,
  // so this comes straight off the wedding record (not the localized overlay).
  const galleries = normalizeSectionPhotos(wedding.section_photos);
  const renderGallery = (key) => {
    const g = galleries[key];
    if (!g?.enabled || g.photos.length === 0) return null;
    return (
      <section className="wp-section wp-gallery">
        <div className="wp-gallery-grid" style={{ columnCount: g.cols }}>
          {g.photos.map((src) => (
            <img key={src} className="wp-gallery-img" src={src} alt="" loading="lazy" />
          ))}
        </div>
      </section>
    );
  };

  // Custom (AI-generated) theme (#60): apply the color-only palette as inline CSS
  // variable overrides. An incomplete/invalid palette falls back to the minimal
  // preset rather than half-applying.
  const customTokens = pageTheme === "custom" ? sanitizeThemeTokens(theme_tokens) : {};
  const hasCustom = isCompleteThemeTokens(customTokens);
  const effectiveTheme = pageTheme === "custom" ? (hasCustom ? "custom" : "minimal") : pageTheme;
  const customStyle = hasCustom ? themeTokenStyle(customTokens) : undefined;

  // Display order is the couple's choice (weddings.name_order) — never join the
  // two names by hand.
  const coupleNames = coupleName(lw);
  const [firstName, secondName] = coupleParts(lw);

  return (
    <>
      <div className="wp" data-theme={effectiveTheme} style={customStyle}>

        {/* Sit below the sticky preview banner (and above it in z-order) when unpublished. */}
        <LanguageSwitcher availableLocales={availableLocales} style={{ position: "absolute", top: is_published ? 16 : 52, right: 16, zIndex: 201 }} />

        {effectiveTheme === "garden" && (
          <div className="wp-leaves-bg">
            {GARDEN_LEAVES.map((l, i) => (
              <LeafIcon
                key={i}
                style={{
                  top: l.top,
                  left: l.left,
                  right: l.right,
                  width: l.w,
                  height: l.h,
                  transform: `rotate(${l.rot}deg)`,
                }}
              />
            ))}
          </div>
        )}

        {!is_published && (
          <div className="wp-preview-banner">
            {t("wedding.previewBanner")}
          </div>
        )}

        {/* ── HERO ── */}
        <section
          className="wp-hero"
          style={{
            backgroundImage: hero_image_url
              ? `linear-gradient(to bottom, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.45) 100%), url(${hero_image_url})`
              : hasCustom
                ? `linear-gradient(160deg, ${customTokens.accentDark} 0%, ${customTokens.heading} 60%, ${customTokens.accent} 100%)`
                : heroGradient(effectiveTheme),
            backgroundSize: "cover",
            backgroundPosition: heroFocalPoint,
            backgroundColor: hasCustom ? customTokens.heading : heroBgColor(effectiveTheme),
          }}
        >

          <div className="wp-hero-content">
            <div className="wp-couple">
              <span className="wp-couple-amp">♡</span>
              {firstName}
              <br />& {secondName}
            </div>

            {wedding_date && (
              <div className="wp-date">{formatLongDate(wedding_date)}</div>
            )}
            {venue_name && (
              <div className="wp-venue">{venue_name}</div>
            )}

            <a className="wp-rsvp-btn" href={rsvpHref}>{t("wedding.rsvpNow")}</a>
          </div>
        </section>

        {/* ── CONTENT SECTIONS ── */}
        <div className="wp-content">

          {renderGallery("afterHero")}

          {/* Our Story */}
          {love_story && (
            <section className="wp-section">
              <div className="wp-section-eyebrow">{t("wedding.story.eyebrow")}</div>
              <div className="wp-section-title">{t("wedding.story.title")}</div>
              <p className="wp-story-text">{love_story}</p>
            </section>
          )}

          {renderGallery("afterOurStory")}

          {/* Fun Q&A */}
          {answeredQA.length > 0 && (
            <section className="wp-section">
              <div className="wp-section-title">{t("wedding.funfacts.title")}</div>
              <div className="wp-qa-grid">
                {answeredQA.map((item) => (
                  <div key={item.id} className="wp-qa-item">
                    <div className="wp-qa-q">{item.q}</div>
                    <div className="wp-qa-a">"{item.answer}"</div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {renderGallery("afterFunQA")}

          {/* The Big Day */}
          <section className="wp-section">
            <div className="wp-section-title">{t("wedding.bigday.title")}</div>
            <div className="wp-timeline">
              {useSmartTimeline ? (
                smartEvents.map((ev) => (
                  <div key={ev.id} className="wp-tl-item">
                    <div className="wp-tl-node"><div className="wp-tl-icon"><WeddingTimelineIcon name={ev.name} /></div><div className="wp-tl-connector" /></div>
                    <div className="wp-tl-body">
                      <div className="wp-tl-label">{ev.name}</div>
                      {ev.start_time && <div className="wp-tl-value">{fmt12h(ev.start_time)}</div>}
                      {(ev.event_date || ev.location) && (
                        <div className="wp-tl-sub">
                          {[ev.event_date ? formatLongDate(ev.event_date) : null, ev.location || null].filter(Boolean).join(" · ")}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                <>
                  {tea_ceremony_time && (
                    <div className="wp-tl-item">
                      <div className="wp-tl-node"><div className="wp-tl-icon"><Coffee size={ICON_SIZE} color={ICON_COLOR} /></div><div className="wp-tl-connector" /></div>
                      <div className="wp-tl-body">
                        <div className="wp-tl-label">{t("wedding.timeline.tea")}</div>
                        <div className="wp-tl-value">{fmt12h(tea_ceremony_time)}</div>
                        {wedding_date && <div className="wp-tl-sub">{formatLongDate(wedding_date)}</div>}
                      </div>
                    </div>
                  )}
                  {ceremony_time && (
                    <div className="wp-tl-item">
                      <div className="wp-tl-node"><div className="wp-tl-icon"><Diamond size={ICON_SIZE} color={ICON_COLOR} /></div><div className="wp-tl-connector" /></div>
                      <div className="wp-tl-body">
                        <div className="wp-tl-label">{t("wedding.timeline.solemnisation")}</div>
                        <div className="wp-tl-value">{fmt12h(ceremony_time)}</div>
                        {!tea_ceremony_time && wedding_date && <div className="wp-tl-sub">{formatLongDate(wedding_date)}</div>}
                      </div>
                    </div>
                  )}
                  {dinner_time && (
                    <div className="wp-tl-item">
                      <div className="wp-tl-node"><div className="wp-tl-icon"><ForkKnife size={ICON_SIZE} color={ICON_COLOR} /></div><div className="wp-tl-connector" /></div>
                      <div className="wp-tl-body">
                        <div className="wp-tl-label">{t(`wedding.timeline.${getMealType(dinner_time)}`)}</div>
                        <div className="wp-tl-value">{fmt12h(dinner_time)}</div>
                      </div>
                    </div>
                  )}
                </>
              )}
              {(venue_name || venue_address) && (
                <div className="wp-tl-item">
                  <div className="wp-tl-node"><div className="wp-tl-icon"><MapPin size={ICON_SIZE} color={ICON_COLOR} /></div><div className="wp-tl-connector" /></div>
                  <div className="wp-tl-body">
                    <div className="wp-tl-label">{t("wedding.timeline.venue")}</div>
                    {venue_name && <div className="wp-tl-value">{venue_name}</div>}
                    {venue_address && (
                      <div className="wp-tl-sub">
                        <span style={{ color: "var(--brown)", opacity: 0.8 }}>{venue_address}</span>
                        <span style={{ display: "flex", gap: 10, marginTop: 4, flexWrap: "wrap" }}>
                          <a href={`https://maps.google.com/?q=${encodeURIComponent(venue_address)}`} target="_blank" rel="noopener noreferrer" style={{ color: "var(--gold-dark)", fontSize: 12 }}>Google Maps ↗</a>
                          <a href={`https://maps.apple.com/?q=${encodeURIComponent(venue_address)}`} target="_blank" rel="noopener noreferrer" style={{ color: "var(--gold-dark)", fontSize: 12 }}>Apple Maps ↗</a>
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
            {dress_code && (
              <div className="wp-dress-badge">
                <strong>{t("wedding.dressCodeLabel")}</strong> {dress_code}
              </div>
            )}
          </section>

          {renderGallery("afterEventDetails")}

          {/* Getting There */}
          {getting_there && (
            <section className="wp-section">
              <div className="wp-section-eyebrow">{t("wedding.gettingthere.eyebrow")}</div>
              <div className="wp-section-title">{t("wedding.gettingthere.title")}</div>
              <div className="wp-getting-there">
                {getting_there.split('\n\n').filter(p => p.trim()).map((para, i) => {
                  const text = para.trim();
                  return (
                    <div key={i} className="wp-getting-there-block">
                      <div className="wp-getting-there-icon"><GettingThereIcon text={text} /></div>
                      <p className="wp-story-text" style={{ margin: 0 }}>{text}</p>
                    </div>
                  );
                })}
              </div>
              {venue_address && (
                <div style={{ marginTop: 24, display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "center" }}>
                  <a
                    href={`https://maps.google.com/?q=${encodeURIComponent(venue_address)}`}
                    target="_blank" rel="noopener noreferrer"
                    className="wp-rsvp-btn"
                    style={{ fontSize: 13, padding: "12px 28px", letterSpacing: "0.06em" }}
                  >
                    Google Maps ↗
                  </a>
                  <a
                    href={`https://maps.apple.com/?q=${encodeURIComponent(venue_address)}`}
                    target="_blank" rel="noopener noreferrer"
                    className="wp-rsvp-btn"
                    style={{ fontSize: 13, padding: "12px 28px", letterSpacing: "0.06em" }}
                  >
                    Apple Maps ↗
                  </a>
                </div>
              )}
            </section>
          )}

          {renderGallery("afterGettingThere")}

          {/* Guest photowall (#138) — flag read off the raw wedding record
              (not the localized overlay), like the other enable_* flags. */}
          {PHOTOWALL_ENABLED && wedding.enable_photowall && (
            <PhotowallSection slug={slug} />
          )}

          {/* RSVP CTA */}
          <section className="wp-section wp-cta">
            <div className="wp-cta-title">{t("wedding.join.title")}</div>
            {rsvp_deadline && (
              <div className="wp-cta-deadline">
                {t("wedding.rsvpBy", { date: formatShortDate(rsvp_deadline) })}
              </div>
            )}
            <a className="wp-cta-btn" href={rsvpHref}>{t("wedding.ctaWaiting", { couple: coupleNames })}</a>
          </section>

        </div>
      </div>
    </>
  );
}
