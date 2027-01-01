import { QRCodeSVG } from "qrcode.react";
import { sheetLeadCode } from "../lib/invite.js";
import { buildRsvpLink } from "../lib/rsvpLink.js";
import { Printer } from "@phosphor-icons/react";
import "./QrPrintSheet.css";

// Printable grid of personalized RSVP QR codes (#155) — one card per primary
// guest that has an rsvp_token, plus a lead card for the wedding site.
// Print isolation follows the SeatingTab window.print() precedent.
export default function QrPrintSheet({ guests, wedding, origin, onClose }) {
  const lead = sheetLeadCode(origin, wedding);
  const invitees = guests
    .filter((g) => !g.primary_guest_id && g.rsvp_token)
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="qr-sheet-overlay">
      <div className="qr-sheet-toolbar">
        <div className="qr-sheet-title">RSVP QR Codes</div>
        <div className="qr-sheet-actions">
          <button className="rsvp-btn rsvp-btn-cancel" onClick={onClose}>Close</button>
          <button className="rsvp-btn rsvp-btn-save" onClick={() => window.print()}><Printer aria-hidden="true" /> Print</button>
        </div>
      </div>
      <div className="qr-sheet-hint">
        Each named QR opens that guest&rsquo;s personalized RSVP link — cut out and paste onto their
        physical invite. Treat them like invites: anyone scanning can RSVP as that guest.
        {wedding?.slug && !wedding.is_published && " Your wedding page isn’t published yet — publish it before handing out the Wedding Site card."}
      </div>
      <div className="qr-sheet-grid">
        <div className="qr-sheet-card">
          <QRCodeSVG value={lead.url} size={140} level="M" marginSize={2} />
          <div className="qr-sheet-name">{lead.label}</div>
          <div className="qr-sheet-sub">for invites without a name</div>
        </div>
        {invitees.map((g) => (
          <div key={g.id} className="qr-sheet-card">
            <QRCodeSVG value={buildRsvpLink(origin, g.rsvp_token)} size={140} level="M" marginSize={2} />
            <div className="qr-sheet-name">{g.name}</div>
            <div className="qr-sheet-sub">RSVP here</div>
          </div>
        ))}
      </div>
    </div>
  );
}
