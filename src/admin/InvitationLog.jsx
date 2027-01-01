import { useState } from "react";
import { filterInvitations, needsSentUpdate, formatSentDate, isSent } from "../lib/invitationLog.js";
import "./InvitationLog.css";

const FILTERS = [
  ["all", "All guests"],
  ["unsent", "Not sent yet"],
  ["sent", "Sent"],
  ["bride", "Bride side"],
  ["groom", "Groom side"],
  ["family", "Family"],
  ["friends", "Friends"],
  ["colleagues", "Colleagues"],
  ["other", "Other"],
];

export default function InvitationLog({ guests, available, onMarkSent }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("all");

  const shown = filterInvitations(guests, filter).sort((a, b) => a.name.localeCompare(b.name));
  const sentCount = filterInvitations(guests, "sent").length;
  const toSend = needsSentUpdate(shown, true).length;
  const toClear = needsSentUpdate(shown, false).length;

  return (
    <>
      <div className="il-panel">
        <button type="button" className="il-hd" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <span className="il-hd-title">Invitations sent</span>
          <span className="il-hd-sub">{sentCount} of {guests.length} guests</span>
          <span className={`il-chevron${open ? " open" : ""}`}>▶</span>
        </button>

        {open && (
          <div className="il-body">
            <div className="il-note">
              {available
                ? "A record for you only. It doesn’t send anything or change anyone’s RSVP. Additional guests are covered by the main guest’s invitation, and guests who registered themselves count as sent."
                : "⚠️ To use this, run supabase/setup.sql again in the Supabase SQL Editor (it keeps your data), then refresh."}
            </div>
            <div className="il-bulk">
              <select className="il-select" aria-label="Show guests" value={filter} onChange={(e) => setFilter(e.target.value)}>
                {FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <button type="button" className="il-btn main" disabled={!available || toSend === 0} onClick={() => onMarkSent(shown, true)}>
                Mark {toSend} as sent
              </button>
              <button type="button" className="il-btn" disabled={!available || toClear === 0} onClick={() => onMarkSent(shown, false)}>
                Mark {toClear} as not sent
              </button>
            </div>
            <div className="il-list">
              {shown.length === 0 && <div className="il-note">No guests match this selection.</div>}
              {shown.map((g) => (
                <label key={g.id} className="il-row">
                  <input
                    type="checkbox"
                    disabled={!available || g.self_registered}
                    checked={isSent(g)}
                    onChange={(e) => onMarkSent([g], e.target.checked)}
                  />
                  <span className="il-name">{g.name}</span>
                  <span className="il-date">{formatSentDate(g.invitation_sent_at) || (g.self_registered ? "Self-registered" : "")}</span>
                </label>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
