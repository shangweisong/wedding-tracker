import { useRef } from "react";
import { DownloadSimple } from "@phosphor-icons/react";
import { QRCodeSVG, QRCodeCanvas } from "qrcode.react";
import "./QrCodeModal.css";

// QR generation is client-side (qrcode.react) on purpose: the CSP img-src
// allowlist blocks external QR image APIs. The hidden canvas renders a
// higher-resolution copy purely for the PNG download (data: URLs are allowed).
export default function QrCodeModal({ url, title, filename, onClose }) {
  const canvasWrapRef = useRef(null);

  const downloadPng = () => {
    const canvas = canvasWrapRef.current?.querySelector("canvas");
    if (!canvas) return;
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = filename;
    a.click();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal qr-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{title}</div>
        <div className="qr-modal-code">
          <QRCodeSVG value={url} size={224} level="M" marginSize={2} />
        </div>
        <div className="qr-modal-url">{url}</div>
        <div ref={canvasWrapRef} style={{ display: "none" }} aria-hidden="true">
          <QRCodeCanvas value={url} size={512} level="M" marginSize={2} />
        </div>
        <div className="modal-actions">
          <button className="rsvp-btn rsvp-btn-cancel" onClick={onClose}>Close</button>
          <button className="rsvp-btn rsvp-btn-save" onClick={downloadPng}><DownloadSimple aria-hidden="true" /> Download PNG</button>
        </div>
      </div>
    </div>
  );
}
