import { useEffect, useRef, useState } from "react";
import { DownloadSimple } from "@phosphor-icons/react";
import { QRCodeCanvas } from "qrcode.react";
import { partyOrder } from "../lib/coupleName.js";
import { LOCALES } from "../i18n/index.jsx";
import {
  INVITE_FONT_STYLES,
  INVITE_LANGUAGES,
  getInviteLocaleNames,
  hasInviteLocaleVenue,
  inviteContent,
  inviteFilename,
  inviteProblems,
  resolveInviteFontStyle,
  resolveInviteLanguage,
} from "../lib/invite.js";
import { drawInvite, loadInviteFonts } from "./drawInvite.js";
import "./InviteModal.css";

const photowallAvailable = import.meta.env.VITE_ENABLE_PHOTOWALL !== "false";
const SHARE_SUPPORTED = typeof navigator !== "undefined" && !!navigator.canShare;
const LANG_STORAGE_KEY = "wt_invite_lang";
const FONT_STORAGE_KEY = "wt_invite_font";
const ENGLISH_VENUE_STORAGE_KEY = "wt_invite_english_venue";
const ENGLISH_VENUE_OPTIONS = [{ id: "yes" }, { id: "no" }];

function readStoredOption(key, list, fallback) {
  try {
    const saved = sessionStorage.getItem(key);
    if (saved && list.some((item) => item.id === saved)) return saved;
  } catch {
    /* ignore storage failures */
  }
  return fallback;
}

function collectSampleText(data) {
  return [
    data.eyebrow,
    ...(data.names || []),
    data.greeting,
    data.inviteLine,
    data.date,
    data.meal,
    data.venue,
    data.address,
    ...(data.secondary
      ? [
        data.secondary.eyebrow,
        ...(data.secondary.names || []),
        data.secondary.greeting,
        data.secondary.inviteLine,
        data.secondary.date,
        data.secondary.meal,
        data.secondary.venue,
        data.secondary.address,
      ]
      : []),
    ...(data.codes || []).map((c) => c.label),
    ...(data.pins || []).map((p) => p.label),
  ].filter(Boolean).join("");
}

// Digital invite preview. A null `guest` gives the general invite. Everything is
// drawn in the browser so personal RSVP links never reach an outside service.
export default function InviteModal({
  wedding,
  guest,
  filename,
  onClose,
  showToast,
  onSaveContentTranslations,
}) {
  const canvasRef = useRef(null);
  const qrRef = useRef(null);
  const [langId, setLangId] = useState(() => readStoredOption(LANG_STORAGE_KEY, INVITE_LANGUAGES, "en"));
  const [fontId, setFontId] = useState(() => readStoredOption(FONT_STORAGE_KEY, INVITE_FONT_STYLES, "classic"));
  const [englishVenue, setEnglishVenue] = useState(() => readStoredOption(ENGLISH_VENUE_STORAGE_KEY, ENGLISH_VENUE_OPTIONS, "no") === "yes");
  const [nameDrafts, setNameDrafts] = useState({});
  const [savingNames, setSavingNames] = useState(false);
  const [file, setFile] = useState(null);
  const [failed, setFailed] = useState(false);
  const [fontsLate, setFontsLate] = useState(false);

  const lang = resolveInviteLanguage(langId);
  const fontStyle = resolveInviteFontStyle(fontId);
  const downloadName = inviteFilename(filename, lang.id);

  const handleLangChange = (nextId) => {
    setLangId(nextId);
    try {
      sessionStorage.setItem(LANG_STORAGE_KEY, nextId);
    } catch {
      /* ignore storage failures */
    }
  };

  const handleFontChange = (nextId) => {
    setFontId(nextId);
    try {
      sessionStorage.setItem(FONT_STORAGE_KEY, nextId);
    } catch {
      /* ignore storage failures */
    }
  };

  const handleEnglishVenueChange = (next) => {
    setEnglishVenue(next);
    try {
      sessionStorage.setItem(ENGLISH_VENUE_STORAGE_KEY, next ? "yes" : "no");
    } catch {
      /* ignore storage failures */
    }
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const { blocking, warnings } = inviteProblems(wedding, { photowallAvailable });
  const blocked = blocking.length > 0;

  const locale = lang.locale;
  const resolvedNames = getInviteLocaleNames(wedding, locale);
  const activeDraft = locale !== "en" ? nameDrafts[locale] : null;
  const curBride = activeDraft ? activeDraft.bride_name : resolvedNames.bride_name;
  const curGroom = activeDraft ? activeDraft.groom_name : resolvedNames.groom_name;

  const directTr = wedding?.content_translations?.[locale] || {};
  const savedBride = String(directTr.bride_name ?? "").trim();
  const savedGroom = String(directTr.groom_name ?? "").trim();
  const namesDirty = locale !== "en" && (curBride.trim() !== savedBride || curGroom.trim() !== savedGroom);

  const updateNameDraft = (field, value) => {
    setNameDrafts((prev) => ({
      ...prev,
      [locale]: {
        bride_name: prev[locale]?.bride_name ?? resolvedNames.bride_name,
        groom_name: prev[locale]?.groom_name ?? resolvedNames.groom_name,
        [field]: value,
      },
    }));
  };

  const saveNames = async () => {
    if (!onSaveContentTranslations || locale === "en" || savingNames) return;
    setSavingNames(true);
    try {
      const ok = await onSaveContentTranslations(locale, {
        bride_name: curBride.trim(),
        groom_name: curGroom.trim(),
      });
      if (ok !== false) {
        setNameDrafts((prev) => {
          const next = { ...prev };
          delete next[locale];
          return next;
        });
      }
    } finally {
      setSavingNames(false);
    }
  };

  // Keyed on serialized content, not object identity: the 5s poll replaces guest rows.
  const content = inviteContent({
    wedding,
    guest,
    origin: window.location.origin,
    photowallAvailable,
    locale,
    bilingual: lang.bilingual,
    nameOverrides: activeDraft,
    englishVenue,
  });
  const contentKey = JSON.stringify(content);
  const hasLocaleVenue = hasInviteLocaleVenue(wedding, locale);
  const missingLocaleVenue = !blocked && locale !== "en" && !hasLocaleVenue;

  useEffect(() => {
    if (blocked) return undefined;
    let cancelled = false;
    const drawData = JSON.parse(contentKey);
    const sampleText = collectSampleText(drawData);
    (async () => {
      setFile(null);
      setFailed(false);
      setFontsLate(false);
      try {
        const pending = await loadInviteFonts(drawData.locale, fontStyle.id, sampleText);
        const draw = () => drawInvite(
          canvasRef.current,
          drawData,
          [...qrRef.current.querySelectorAll("canvas")],
          { fontStyle: fontStyle.id },
        );
        if (cancelled) return;
        draw();
        if (pending) {
          // Slow connection: show this much, but only offer the finished picture.
          setFontsLate(true);
          await pending.late;
          if (cancelled) return;
          setFontsLate(false);
          draw();
        }
        // Prepared up front: share() must run directly inside the tap.
        const blob = await new Promise((resolve) => canvasRef.current.toBlob(resolve, "image/png"));
        if (cancelled) return;
        if (!blob) throw new Error("PNG export failed");
        setFile(new File([blob], downloadName, { type: "image/png" }));
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, [blocked, contentKey, fontStyle.id, downloadName]);

  const download = () => {
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = downloadName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const share = async () => {
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      if (e.name !== "AbortError") showToast("Sharing failed — download the invite instead");
    }
  };

  const title = guest ? `Invite for ${guest.name}` : "General invite";
  const summary = [
    title,
    content.eyebrow,
    ...content.names,
    content.greeting,
    content.inviteLine,
    content.date,
    content.meal,
    content.venue,
    content.address,
    ...(content.secondary ? [content.secondary.eyebrow, ...(content.secondary.names || []), content.secondary.inviteLine, content.secondary.date] : []),
    ...content.codes.map((c) => `QR code: ${c.label}`),
    ...content.pins.map((p) => `${p.label}: ${p.value}`),
  ].filter(Boolean).join(". ");

  const localeLabel = LOCALES[locale]?.label || locale;
  const siblingLabel = locale === "zh-CN" ? LOCALES["zh-TW"].label : locale === "zh-TW" ? LOCALES["zh-CN"].label : "";
  const orderedSides = partyOrder(wedding);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal invite-modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{title}</div>
        {!blocked && (
          <div className="invite-controls">
            <div className="invite-control">
              <label className="invite-control-label" htmlFor="invite-lang-select">Language</label>
              <select
                id="invite-lang-select"
                className="invite-select"
                value={lang.id}
                onChange={(e) => handleLangChange(e.target.value)}
              >
                {INVITE_LANGUAGES.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </div>
            <div className="invite-control">
              <label className="invite-control-label" htmlFor="invite-font-select">Font</label>
              <select
                id="invite-font-select"
                className="invite-select"
                value={fontStyle.id}
                onChange={(e) => handleFontChange(e.target.value)}
              >
                {INVITE_FONT_STYLES.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </div>
          </div>
        )}
        {!blocked && locale !== "en" && (
          <div className="invite-names-box">
            <div className="invite-names-head">
              <span className="invite-names-title">
                Couple names ({localeLabel})
                {!activeDraft && resolvedNames.fromSibling && siblingLabel && (
                  <span className="invite-names-badge">From {siblingLabel}</span>
                )}
              </span>
              {onSaveContentTranslations && namesDirty && (
                <button
                  type="button"
                  className="invite-names-save"
                  onClick={saveNames}
                  disabled={savingNames}
                >
                  {savingNames ? "Saving…" : "Save"}
                </button>
              )}
            </div>
            <div className="invite-names-grid">
              {orderedSides.map((side) => {
                const isBride = side === "bride";
                const field = isBride ? "bride_name" : "groom_name";
                const label = isBride ? "Bride's name" : "Groom's name";
                const fallback = isBride ? wedding?.bride_name : wedding?.groom_name;
                const value = isBride ? curBride : curGroom;
                return (
                  <label key={side} className="invite-name-field">
                    <span>{label}</span>
                    <input
                      type="text"
                      className="invite-name-input"
                      aria-label={`${label} (${localeLabel})`}
                      value={value}
                      placeholder={fallback || label}
                      onChange={(e) => updateNameDraft(field, e.target.value)}
                    />
                  </label>
                );
              })}
            </div>
          </div>
        )}
        {!blocked && locale !== "en" && hasLocaleVenue && (
          <label className="invite-check">
            <input type="checkbox" checked={englishVenue} onChange={(e) => handleEnglishVenueChange(e.target.checked)} />
            Show venue and address in English{lang.bilingual ? " only" : ""}
          </label>
        )}
        {missingLocaleVenue && (
          <div className="invite-tip">
            Venue name and address use English until added under <strong>Wedding Page → Translations</strong>.
          </div>
        )}
        {[...blocking, ...warnings].map((p) => <div key={p} className="invite-problem">{p}</div>)}
        {failed && <div className="invite-problem">The invite couldn&rsquo;t be created. Close this and try again.</div>}
        {!blocked && (
          <>
            {fontsLate && <div className="invite-tip" role="status">Still loading this font. The download will be ready when it&rsquo;s done.</div>}
            <canvas ref={canvasRef} className="invite-preview" role="img" aria-label={summary} />
            <div ref={qrRef} style={{ display: "none" }} aria-hidden="true">
              {content.codes.map((c) => (
                <QRCodeCanvas key={`${c.label}:${c.url}`} value={c.url} size={680} level="M" marginSize={2} />
              ))}
            </div>
            {guest && (
              <div className="invite-note">
                Send this only to {guest.name} — anyone with the &ldquo;{content.codes[1]?.label || "RSVP here"}&rdquo; code can reply as them.
              </div>
            )}
          </>
        )}
        <div className="modal-actions">
          <button type="button" className="rsvp-btn rsvp-btn-cancel" onClick={onClose}>Close</button>
          {!blocked && SHARE_SUPPORTED && file && navigator.canShare({ files: [file] }) && (
            <button type="button" className="rsvp-btn rsvp-btn-link" onClick={share}>Share</button>
          )}
          {!blocked && (
            <button type="button" className="rsvp-btn rsvp-btn-save" onClick={download} disabled={!file}><DownloadSimple aria-hidden="true" /> Download PNG</button>
          )}
        </div>
      </div>
    </div>
  );
}
