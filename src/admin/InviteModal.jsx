import { useEffect, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import {
  INVITE_LANGUAGES,
  hasInviteLocaleContent,
  inviteContent,
  inviteFilename,
  inviteProblems,
  resolveInviteLanguage,
} from "../lib/invite.js";
import { drawInvite, loadInviteFonts } from "./drawInvite.js";
import "./InviteModal.css";

const photowallAvailable = import.meta.env.VITE_ENABLE_PHOTOWALL !== "false";
const SHARE_SUPPORTED = typeof navigator !== "undefined" && !!navigator.canShare;
const LANG_STORAGE_KEY = "wt_invite_lang";

function readInitialInviteLang() {
  try {
    const saved = sessionStorage.getItem(LANG_STORAGE_KEY);
    if (saved && INVITE_LANGUAGES.some((l) => l.id === saved)) return saved;
  } catch {
    /* ignore storage failures */
  }
  return "en";
}

// Digital invite preview. A null `guest` gives the general invite. Everything is
// drawn in the browser so personal RSVP links never reach an outside service.
export default function InviteModal({ wedding, guest, filename, onClose, showToast }) {
  const canvasRef = useRef(null);
  const qrRef = useRef(null);
  const [langId, setLangId] = useState(readInitialInviteLang);
  const [file, setFile] = useState(null);
  const [failed, setFailed] = useState(false);

  const lang = resolveInviteLanguage(langId);
  const downloadName = inviteFilename(filename, lang.id);

  const handleLangChange = (nextId) => {
    setLangId(nextId);
    try {
      sessionStorage.setItem(LANG_STORAGE_KEY, nextId);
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
  // Keyed on serialized content, not object identity: the 5s poll replaces guest rows.
  const content = inviteContent({
    wedding,
    guest,
    origin: window.location.origin,
    photowallAvailable,
    locale: lang.locale,
    bilingual: lang.bilingual,
  });
  const contentKey = JSON.stringify(content);
  const missingLocaleFields = !blocked && lang.locale !== "en" && !hasInviteLocaleContent(wedding, lang.locale);

  useEffect(() => {
    if (blocked) return undefined;
    let cancelled = false;
    const drawData = JSON.parse(contentKey);
    (async () => {
      setFile(null);
      setFailed(false);
      try {
        await loadInviteFonts(drawData.locale);
        if (cancelled) return;
        drawInvite(canvasRef.current, drawData, [...qrRef.current.querySelectorAll("canvas")]);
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
  }, [blocked, contentKey, downloadName]);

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
    ...(content.secondary ? [content.secondary.eyebrow, content.secondary.inviteLine, content.secondary.date] : []),
    ...content.codes.map((c) => `QR code: ${c.label}`),
    ...content.pins.map((p) => `${p.label}: ${p.value}`),
  ].filter(Boolean).join(". ");

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal invite-modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{title}</div>
        {!blocked && (
          <div className="invite-lang-row">
            <label className="invite-lang-label" htmlFor="invite-lang-select">Language</label>
            <select
              id="invite-lang-select"
              className="invite-lang-select"
              value={lang.id}
              onChange={(e) => handleLangChange(e.target.value)}
            >
              {INVITE_LANGUAGES.map((opt) => (
                <option key={opt.id} value={opt.id}>{opt.label}</option>
              ))}
            </select>
          </div>
        )}
        {missingLocaleFields && (
          <div className="invite-tip">
            Couple names and venue use your English text until added manually under <strong>Wedding Page → Translations</strong>.
          </div>
        )}
        {[...blocking, ...warnings].map((p) => <div key={p} className="invite-problem">{p}</div>)}
        {failed && <div className="invite-problem">The invite couldn&rsquo;t be created. Close this and try again.</div>}
        {!blocked && (
          <>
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
            <button type="button" className="rsvp-btn rsvp-btn-save" onClick={download} disabled={!file}>⬇ Download PNG</button>
          )}
        </div>
      </div>
    </div>
  );
}
