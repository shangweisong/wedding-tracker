import { useEffect, useMemo, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { inviteContent, inviteProblems } from "../lib/invite.js";
import { drawInvite, loadInviteFonts } from "./drawInvite.js";

const styles = `
  .invite-modal { max-width: 420px; max-height: calc(100vh - 40px); overflow-y: auto; text-align: center; }
  .invite-modal .modal-title { margin-bottom: 12px; }
  .invite-modal canvas.invite-preview { display: block; width: auto; height: auto; max-width: 100%; max-height: 60vh; margin: 0 auto; box-shadow: var(--shadow-lg); }
  .invite-note { font-size: 12px; line-height: 1.5; color: var(--brown); margin-top: 12px; }
  .invite-problem { font-size: 13px; line-height: 1.5; color: var(--red); background: var(--red-soft); border-radius: 8px; padding: 8px 12px; margin-bottom: 12px; }
  .invite-modal .modal-actions { justify-content: center; flex-wrap: wrap; }
`;

const photowallAvailable = import.meta.env.VITE_ENABLE_PHOTOWALL !== "false";
const SHARE_SUPPORTED = typeof navigator !== "undefined" && !!navigator.canShare;

// Digital invite preview. A null `guest` gives the general invite. Everything is
// drawn in the browser so personal RSVP links never reach an outside service.
export default function InviteModal({ wedding, guest, filename, onClose, showToast }) {
  const canvasRef = useRef(null);
  const qrRef = useRef(null);
  const [file, setFile] = useState(null);
  const [failed, setFailed] = useState(false);

  const { blocking, warnings } = inviteProblems(wedding, { photowallAvailable });
  const blocked = blocking.length > 0;
  // Keyed on content, not object identity: the 5s poll replaces guest rows.
  const contentKey = JSON.stringify(inviteContent({ wedding, guest, origin: window.location.origin, photowallAvailable }));
  const content = useMemo(() => JSON.parse(contentKey), [contentKey]);

  useEffect(() => {
    if (blocked) return undefined;
    let cancelled = false;
    (async () => {
      setFile(null);
      setFailed(false);
      try {
        await loadInviteFonts();
        if (cancelled) return;
        drawInvite(canvasRef.current, content, [...qrRef.current.querySelectorAll("canvas")]);
        // Prepared up front: share() must run directly inside the tap.
        const blob = await new Promise((resolve) => canvasRef.current.toBlob(resolve, "image/png"));
        if (cancelled) return;
        if (!blob) throw new Error("PNG export failed");
        setFile(new File([blob], filename, { type: "image/png" }));
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, [blocked, content, filename]);

  const download = () => {
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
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
  const summary = [title, ...content.names, content.greeting, content.date, content.venue, content.address,
    ...content.codes.map((c) => `QR code: ${c.label}`), ...content.pins.map((p) => `${p.label}: ${p.value}`)].filter(Boolean).join(". ");

  return (
    <div className="modal-overlay" onClick={onClose}>
      <style>{styles}</style>
      <div className="modal invite-modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{title}</div>
        {[...blocking, ...warnings].map((p) => <div key={p} className="invite-problem">{p}</div>)}
        {failed && <div className="invite-problem">The invite couldn&rsquo;t be created. Close this and try again.</div>}
        {!blocked && (
          <>
            <canvas ref={canvasRef} className="invite-preview" role="img" aria-label={summary} />
            <div ref={qrRef} style={{ display: "none" }} aria-hidden="true">
              {content.codes.map((c) => (
                <QRCodeCanvas key={c.label} value={c.url} size={680} level="M" marginSize={2} />
              ))}
            </div>
            {guest && (
              <div className="invite-note">
                Send this only to {guest.name} — anyone with the &ldquo;RSVP here&rdquo; code can reply as them.
              </div>
            )}
          </>
        )}
        <div className="modal-actions">
          <button className="rsvp-btn rsvp-btn-cancel" onClick={onClose}>Close</button>
          {!blocked && SHARE_SUPPORTED && file && navigator.canShare({ files: [file] }) && (
            <button className="rsvp-btn rsvp-btn-link" onClick={share}>Share</button>
          )}
          {!blocked && (
            <button className="rsvp-btn rsvp-btn-save" onClick={download} disabled={!file}>⬇ Download PNG</button>
          )}
        </div>
      </div>
    </div>
  );
}
