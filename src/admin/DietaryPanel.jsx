import { useState } from "react";
import "./InvitationLog.css"; // same panel look as "Invitations sent"
import "./DietaryPanel.css";

/** Guests who stated a dietary restriction (entries from dietaryList). */
export default function DietaryPanel({ entries }) {
  const [open, setOpen] = useState(false);
  if (!entries.length) return null;

  return (
    <div className="il-panel">
      <button type="button" className="il-hd" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="il-hd-title">Dietary restrictions</span>
        <span className="il-hd-sub">{entries.length} guest{entries.length !== 1 ? "s" : ""}</span>
        <span className={`il-chevron${open ? " open" : ""}`}>▶</span>
      </button>

      {open && (
        <ul className="diet-list">
          {entries.map(({ guest, notes }) => (
            <li key={guest.id} className="diet-row">
              <span className="diet-name">
                {guest.name}
                {guest.rsvp_status !== "confirmed" && <span className="diet-pending"> (not confirmed)</span>}
              </span>
              <span className="diet-notes">
                {notes.map(({ text, events }) => (
                  <span key={text} className="diet-note">
                    {/* Say which event only when the guest's notes differ. */}
                    {notes.length > 1 && events.length > 0 && `${events.join(", ")}: `}{text}
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
