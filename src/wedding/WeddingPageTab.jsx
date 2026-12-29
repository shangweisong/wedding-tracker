import { useState, useEffect, useRef } from "react";
import { normalizeSectionPhotos } from "../lib/sectionPhotos.js";
import { normalizeFocalPoint } from "../lib/heroFocalPoint.js";
import { coupleParts, partyOrder } from "../lib/coupleName.js";
import { DEFAULT_TIMEZONE, TIMEZONE_OPTIONS } from "../lib/rsvpDeadline.js";
import { HeroPhotoSection, PhotoGalleriesSection } from "./sections/MediaSections.jsx";
import { ThemeSection, PublishSection } from "./sections/ThemeAndPublishSection.jsx";
import FunQaSection from "./sections/FunQaSection.jsx";
import TranslationsSection from "./sections/TranslationsSection.jsx";
import "./WeddingPageTab.css";

const FUN_QUESTIONS = [
  { id: "how_met",     q: "How did you two meet?" },
  { id: "proposal",    q: "How did the proposal happen?" },
  { id: "first_ily",   q: "Who said 'I love you' first?" },
  { id: "best_cook",   q: "Who's the better cook?" },
  { id: "funnier",     q: "Who's funnier?" },
  { id: "fiercer",     q: "Who's fiercer?" },
  { id: "best_memory", q: "What's your favourite memory together?" },
  { id: "first_date",  q: "What happened on your first date?" },
];

const FUN_QUESTIONS_BY_ID = Object.fromEntries(FUN_QUESTIONS.map((q) => [q.id, q.q]));

function slugify(s) {
  return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

// Suggested only — offered when the slug field is still empty, so an already
// saved public URL is never rewritten by a name-order change.
function defaultSlug(wedding) {
  const [first, second] = coupleParts(wedding);
  if (!first || !second) return "";
  return `${slugify(first)}-and-${slugify(second)}`;
}

function buildCustomQA(funQa) {
  const arr = Array.isArray(funQa) ? funQa : [];
  if (arr.length === 0) {
    return FUN_QUESTIONS.map((q) => ({ id: q.id, q: q.q, answer: "" }));
  }
  return arr.map((item) => ({
    id: item.id,
    q: item.q || FUN_QUESTIONS_BY_ID[item.id] || "",
    answer: item.answer || "",
  }));
}

// The form's fields as saved.
function formValues(wedding) {
  return {
    slug: wedding.slug || defaultSlug(wedding),
    loveStory: wedding.love_story || "",
    dresscode: wedding.dress_code || "",
    heroUrl: wedding.hero_image_url || "",
    heroFocalPoint: normalizeFocalPoint(wedding.hero_focal_point),
    rsvpDeadline: wedding.rsvp_deadline || "",
    lockAfterDeadline: !!wedding.lock_rsvp_after_deadline,
    weddingTimezone: wedding.wedding_timezone || DEFAULT_TIMEZONE,
    mealOptions: wedding.meal_options || "",
    gettingThere: wedding.getting_there || "",
    smokingNotice: wedding.smoking_notice || "",
    parkingNotice: wedding.parking_notice || "",
    extraNotice: wedding.extra_notice || "",
    isPublished: wedding.is_published || false,
    pageTheme: wedding.theme || "minimal",
    enableFunRsvpOptions: wedding.enable_fun_rsvp_options || false,
    customQA: buildCustomQA(wedding.fun_qa),
    translations: wedding.content_translations || {},
    themeTokens: wedding.theme_tokens || {},
    sectionPhotos: normalizeSectionPhotos(wedding.section_photos),
  };
}

const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export default function WeddingPageTab({ wedding, onSave, onUnsavedChange, showToast }) {
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const [slug, setSlug] = useState("");
  const [loveStory, setLoveStory] = useState("");
  const [dresscode, setDresscode] = useState("");
  const [heroUrl, setHeroUrl] = useState("");
  const [heroFocalPoint, setHeroFocalPoint] = useState("center");
  const [rsvpDeadline, setRsvpDeadline] = useState("");
  const [lockAfterDeadline, setLockAfterDeadline] = useState(false);
  const [weddingTimezone, setWeddingTimezone] = useState(DEFAULT_TIMEZONE);
  const [mealOptions, setMealOptions] = useState("");
  const [gettingThere, setGettingThere] = useState("");
  const [smokingNotice, setSmokingNotice] = useState("");
  const [parkingNotice, setParkingNotice] = useState("");
  const [extraNotice, setExtraNotice] = useState("");
  const [isPublished, setIsPublished] = useState(false);
  const [pageTheme, setPageTheme] = useState("minimal");
  const [themeTokens, setThemeTokens] = useState({});
  const [enableFunRsvpOptions, setEnableFunRsvpOptions] = useState(false);
  const [customQA, setCustomQA] = useState([]);
  const [sectionPhotos, setSectionPhotos] = useState(() => normalizeSectionPhotos(null));
  const [translations, setTranslations] = useState({});

  const current = {
    slug,
    loveStory,
    dresscode,
    heroUrl,
    heroFocalPoint,
    rsvpDeadline,
    lockAfterDeadline,
    weddingTimezone,
    mealOptions,
    gettingThere,
    smokingNotice,
    parkingNotice,
    extraNotice,
    isPublished,
    pageTheme,
    enableFunRsvpOptions,
    customQA,
    translations,
    themeTokens,
    sectionPhotos,
  };
  const [saved, setSaved] = useState(null); // formValues the edits started from
  const savedRef = useRef(null);

  useEffect(() => {
    if (!wedding) return;
    const next = formValues(wedding);
    const before = savedRef.current;
    // Saving Wedding Setup also reloads the wedding: keep edits made here meanwhile.
    const load = (key, set) => set((value) => (!before || sameValue(value, before[key]) ? next[key] : value));
    load("slug", setSlug);
    load("loveStory", setLoveStory);
    load("dresscode", setDresscode);
    load("heroUrl", setHeroUrl);
    load("heroFocalPoint", setHeroFocalPoint);
    load("rsvpDeadline", setRsvpDeadline);
    load("lockAfterDeadline", setLockAfterDeadline);
    load("weddingTimezone", setWeddingTimezone);
    load("mealOptions", setMealOptions);
    load("gettingThere", setGettingThere);
    load("smokingNotice", setSmokingNotice);
    load("parkingNotice", setParkingNotice);
    load("extraNotice", setExtraNotice);
    load("isPublished", setIsPublished);
    load("pageTheme", setPageTheme);
    load("enableFunRsvpOptions", setEnableFunRsvpOptions);
    load("customQA", setCustomQA);
    load("translations", setTranslations);
    load("themeTokens", setThemeTokens);
    load("sectionPhotos", setSectionPhotos);
    savedRef.current = next;
    setSaved(next);
  }, [wedding]);

  const isUnsaved = !!saved && Object.keys(saved).some((key) => !sameValue(current[key], saved[key]));
  useEffect(() => {
    onUnsavedChange?.("page", isUnsaved);
    return () => onUnsavedChange?.("page", false);
  }, [isUnsaved, onUnsavedChange]);

  if (wedding === undefined) {
    return (
      <div style={{ padding: 40, textAlign: "center", color: "var(--brown)", opacity: 0.8 }}>Loading…</div>
    );
  }

  const pageUrl = `${window.location.origin}/wedding/${slug}`;

  const copyUrl = () => {
    navigator.clipboard.writeText(pageUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const nameFields = {
    bride: { key: "bride_name", label: "Bride's Name", en: wedding?.bride_name || "" },
    groom: { key: "groom_name", label: "Groom's Name", en: wedding?.groom_name || "" },
  };
  const sourceFields = [
    ...partyOrder(wedding).map((side) => nameFields[side]),
    { key: "love_story",     label: "Your Story",     en: loveStory },
    { key: "dress_code",     label: "Dress Code",     en: dresscode },
    { key: "venue_name",     label: "Venue Name",     en: wedding?.venue_name || "" },
    { key: "venue_address",  label: "Venue Address",  en: wedding?.venue_address || "" },
    { key: "getting_there",  label: "Getting There",  en: gettingThere },
    { key: "smoking_notice", label: "Smoking notice", en: smokingNotice },
    { key: "parking_notice", label: "Parking notice", en: parkingNotice },
    { key: "extra_notice",   label: "Extra notice",   en: extraNotice },
  ];

  const save = async () => {
    const funQa = customQA
      .filter((item) => item.answer?.trim())
      .map((item) => ({ id: item.id, q: item.q.trim(), answer: item.answer.trim() }));

    setSaving(true);
    const before = savedRef.current;
    savedRef.current = null; // everything here is being saved, so load it all back
    const ok = await onSave({
      slug: slug.trim() || defaultSlug(wedding),
      love_story: loveStory.trim(),
      dress_code: dresscode.trim(),
      hero_image_url: heroUrl.trim(),
      hero_focal_point: normalizeFocalPoint(heroFocalPoint),
      fun_qa: funQa,
      rsvp_deadline: rsvpDeadline || null,
      lock_rsvp_after_deadline: rsvpDeadline ? lockAfterDeadline : false,
      wedding_timezone: weddingTimezone || DEFAULT_TIMEZONE,
      is_published: isPublished,
      meal_options: mealOptions.trim(),
      getting_there: gettingThere.trim(),
      theme: pageTheme,
      enable_fun_rsvp_options: enableFunRsvpOptions,
      smoking_notice: smokingNotice.trim(),
      parking_notice: parkingNotice.trim(),
      extra_notice: extraNotice.trim(),
      content_translations: { ...(wedding?.content_translations || {}), ...translations },
      theme_tokens: themeTokens,
      section_photos: sectionPhotos,
    });
    if (ok === false) savedRef.current = before;
    setSaving(false);
  };

  const sections = [
    { id: "wpt-url", label: "URL & Settings" },
    { id: "wpt-hero", label: "Hero Photo" },
    { id: "wpt-galleries", label: "Photo Galleries" },
    { id: "wpt-story", label: "Your Story" },
    { id: "wpt-getting-there", label: "Getting There" },
    { id: "wpt-notices", label: "Note to Guests" },
    { id: "wpt-qa", label: "Fun Q&A" },
    { id: "wpt-theme", label: "Page Theme" },
    { id: "wpt-publish", label: "Publish" },
    { id: "wpt-translations", label: "Translations" },
  ];

  return (
    <div className="wpt-layout">
      <nav className="wpt-nav" aria-label="Wedding page sections">
        <div className="wpt-nav-title">Sections</div>
        {sections.map((sec) => (
          <a key={sec.id} className="wpt-nav-link" href={`#${sec.id}`}>
            {sec.label}
          </a>
        ))}
      </nav>

      <div className="wpt">
        {/* ── PAGE URL & GENERAL SETTINGS ── */}
        <section id="wpt-url" className="wpt-card wpt-anchor">
          <div className="wpt-card-title">Your Wedding Page URL</div>
          <div className="wpt-card-sub">
            Guests visit this link to read your story and RSVP.
            The slug is auto-generated from your names — you can customise it.
          </div>

          <div className="wpt-field">
            <label className="wpt-label" htmlFor="page-url">Page URL</label>
            <div className="wpt-url-row">
              <span className="wpt-url-prefix">{window.location.origin}/wedding/</span>
              <input
                id="page-url"
                className="wpt-url-input"
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/--+/g, "-"))}
                placeholder="your-names-here"
              />
              <button type="button" className="wpt-copy-btn" onClick={copyUrl}>
                {copied ? "Copied!" : "Copy link"}
              </button>
            </div>
            {slug && (
              <a className="wpt-preview-link" href={`/wedding/${slug}`} target="_blank" rel="noopener noreferrer">
                Preview page ↗
              </a>
            )}
          </div>

          <div className="wpt-field">
            <label className="wpt-label" htmlFor="page-rsvp-deadline">RSVP Deadline <span className="wpt-label-opt">(optional)</span></label>
            <input id="page-rsvp-deadline" className="wpt-input" type="date" value={rsvpDeadline} onChange={(e) => setRsvpDeadline(e.target.value)} />
          </div>

          {rsvpDeadline && (
            <div className="wpt-field">
              <div className="wpt-publish-row">
                <div className="wpt-publish-info">
                  <div className="wpt-publish-title">
                    Close RSVP after the deadline {lockAfterDeadline ? "on" : "off"}
                  </div>
                  <div className="wpt-publish-desc">
                    {lockAfterDeadline
                      ? "From the day after the deadline, guests see a notice asking them to contact you instead of the form. You can still edit any answer from the Guest List."
                      : "Guests can keep submitting and changing their RSVP after the deadline."}
                  </div>
                </div>
                <label className="wpt-toggle">
                  <input
                    type="checkbox"
                    aria-label="Close RSVP after the deadline"
                    checked={lockAfterDeadline}
                    onChange={(e) => setLockAfterDeadline(e.target.checked)}
                  />
                  <div className="wpt-toggle-track" />
                  <div className="wpt-toggle-thumb" />
                </label>
              </div>
            </div>
          )}

          <div className="wpt-field">
            <label className="wpt-label" htmlFor="page-wedding-timezone">
              Wedding Timezone
              <span className="wpt-label-opt">(for calendar invites and the RSVP deadline)</span>
            </label>
            <select
              id="page-wedding-timezone"
              className="wpt-select"
              value={weddingTimezone}
              onChange={(e) => setWeddingTimezone(e.target.value)}
            >
              {(TIMEZONE_OPTIONS.includes(weddingTimezone)
                ? TIMEZONE_OPTIONS
                : [weddingTimezone, ...TIMEZONE_OPTIONS]
              ).map((tz) => (
                <option key={tz} value={tz}>{tz}</option>
              ))}
            </select>
          </div>

          <div className="wpt-field">
            <label className="wpt-label" htmlFor="page-meal-options">Meal Options <span className="wpt-label-opt">(comma-separated, shown on RSVP form; blank = Halal, Vegetarian, Normal)</span></label>
            <input
              id="page-meal-options"
              className="wpt-input"
              value={mealOptions}
              maxLength={200}
              onChange={(e) => setMealOptions(e.target.value)}
              placeholder="e.g. Chicken, Fish, Vegetarian"
            />
          </div>

          <div className="wpt-field">
            <label className="wpt-label" htmlFor="page-dress-code">Dress Code <span className="wpt-label-opt">(optional)</span></label>
            <input
              id="page-dress-code"
              className="wpt-input"
              value={dresscode}
              onChange={(e) => setDresscode(e.target.value)}
              placeholder="e.g. Smart Casual, Black Tie Optional"
            />
          </div>
        </section>

        <section id="wpt-hero" className="wpt-anchor">
          <HeroPhotoSection
            heroUrl={heroUrl}
            onHeroUrlChange={setHeroUrl}
            heroFocalPoint={heroFocalPoint}
            onHeroFocalPointChange={setHeroFocalPoint}
            showToast={showToast}
          />
        </section>

        <section id="wpt-galleries" className="wpt-anchor">
          <PhotoGalleriesSection
            sectionPhotos={sectionPhotos}
            onSectionPhotosChange={setSectionPhotos}
            showToast={showToast}
          />
        </section>

        {/* ── YOUR STORY ── */}
        <section id="wpt-story" className="wpt-card wpt-anchor">
          <div className="wpt-card-title">Your Story</div>
          <div className="wpt-card-sub">Tell guests how you met. Leave blank to hide this section.</div>
          <textarea
            className="wpt-textarea"
            aria-label="Your story"
            style={{ minHeight: 140 }}
            value={loveStory}
            onChange={(e) => setLoveStory(e.target.value)}
            placeholder="We met at a mutual friend's party in 2019. Wei Ming spilled a drink on Siew Yong's dress…"
            maxLength={5000}
          />
          <div style={{ fontSize: 12, color: "var(--brown)", opacity: 0.8, textAlign: "right", marginTop: 4 }}>
            {loveStory.length} / 5000
          </div>
        </section>

        {/* ── GETTING THERE ── */}
        <section id="wpt-getting-there" className="wpt-card wpt-anchor">
          <div className="wpt-card-title">Getting There</div>
          <div className="wpt-card-sub">
            Help guests find the venue — MRT stops, bus routes, parking, or any special entry notes.
            Leave blank to hide this section.
          </div>
          <textarea
            className="wpt-textarea"
            aria-label="Getting there"
            style={{ minHeight: 120 }}
            value={gettingThere}
            onChange={(e) => setGettingThere(e.target.value)}
            placeholder={"By MRT: Alight at Orchard station (NS22), take Exit B and walk 5 minutes.\nBy car: Parking is available at [Car Park Name]. Enter via [Street Name].\nDrop-off: Use the main entrance on [Street]."}
            maxLength={2000}
          />
          <div style={{ fontSize: 12, color: "var(--brown)", opacity: 0.8, textAlign: "right", marginTop: 4 }}>
            {gettingThere.length} / 2000
          </div>
        </section>

        {/* ── NOTE TO GUESTS ── */}
        <section id="wpt-notices" className="wpt-card wpt-anchor">
          <div className="wpt-card-title">Note to Guests</div>
          <div className="wpt-card-sub">
            Optional notices shown on the RSVP form (only when attending). Leave a field blank to hide it.
          </div>
          <label className="wpt-label" htmlFor="page-parking-notice">Parking notice</label>
          <textarea
            id="page-parking-notice"
            className="wpt-textarea"
            style={{ minHeight: 72 }}
            value={parkingNotice}
            onChange={(e) => setParkingNotice(e.target.value)}
            placeholder="e.g. Free parking at Basement 2; validate your ticket at the reception table."
            maxLength={500}
          />
          <div style={{ fontSize: 12, color: "var(--brown)", opacity: 0.8, textAlign: "right", marginTop: 4 }}>
            {parkingNotice.length} / 500
          </div>
          <label className="wpt-label" htmlFor="page-smoking-notice" style={{ marginTop: 12 }}>Smoking notice</label>
          <textarea
            id="page-smoking-notice"
            className="wpt-textarea"
            style={{ minHeight: 72 }}
            value={smokingNotice}
            onChange={(e) => setSmokingNotice(e.target.value)}
            placeholder="e.g. Smoking is only permitted at the designated area outside the main lobby."
            maxLength={500}
          />
          <div style={{ fontSize: 12, color: "var(--brown)", opacity: 0.8, textAlign: "right", marginTop: 4 }}>
            {smokingNotice.length} / 500
          </div>
          <label className="wpt-label" htmlFor="page-extra-notice" style={{ marginTop: 12 }}>Extra notice</label>
          <textarea
            id="page-extra-notice"
            className="wpt-textarea"
            style={{ minHeight: 72 }}
            value={extraNotice}
            onChange={(e) => setExtraNotice(e.target.value)}
            placeholder="e.g. The ballroom is air-conditioned — bring a light jacket. Kids' corner available."
            maxLength={500}
          />
          <div style={{ fontSize: 12, color: "var(--brown)", opacity: 0.8, textAlign: "right", marginTop: 4 }}>
            {extraNotice.length} / 500
          </div>
        </section>

        <section id="wpt-qa" className="wpt-anchor">
          <FunQaSection customQA={customQA} onChange={setCustomQA} />
        </section>

        <section id="wpt-theme" className="wpt-anchor">
          <ThemeSection
            pageTheme={pageTheme}
            onPageThemeChange={setPageTheme}
            themeTokens={themeTokens}
            onThemeTokensChange={setThemeTokens}
            showToast={showToast}
          />
        </section>

        <section id="wpt-publish" className="wpt-anchor">
          <PublishSection
            isPublished={isPublished}
            onIsPublishedChange={setIsPublished}
            slug={slug}
            pageUrl={pageUrl}
            enableFunRsvpOptions={enableFunRsvpOptions}
            onEnableFunRsvpOptionsChange={setEnableFunRsvpOptions}
          />
        </section>

        <section id="wpt-translations" className="wpt-anchor">
          <TranslationsSection
            sourceFields={sourceFields}
            customQA={customQA}
            translations={translations}
            onTranslationsChange={setTranslations}
          />
        </section>

        {/* ── SAVE ── */}
        <div className="wpt-save-row">
          {isUnsaved && <span className="wpt-unsaved" role="status">Unsaved changes</span>}
          <button type="button" className="wpt-btn-gold" onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save wedding page"}
          </button>
        </div>
      </div>
    </div>
  );
}
