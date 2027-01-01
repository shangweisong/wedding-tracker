import { useState } from "react";
import { formatTimeLabel } from "../lib/runsheetTime.js";

const toMinutes = (value) => {
  const n = value === "" ? null : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};

/** The runsheet on a phone: one card per item, opened one at a time to edit. */
export default function RunsheetCards({ items, isReadOnly, mark, onChange, onMove, onDelete, onAdd }) {
  const [openId, setOpenId] = useState(null);

  return (
    <div className="rs-cards">
      {items.length === 0 && (
        <div className="rs-empty-readonly">
          <div className="rs-empty-icon">📋</div>
          <div className="rs-empty-text">No runsheet items yet</div>
        </div>
      )}
      {items.map((item, idx) => {
        const state = mark(item.id);
        const name = item.event || "New item";
        const set = (patch) => onChange(item.id, patch);
        const length = item.durationMin != null ? `${item.durationMin} min` : item.durationText;
        if (!isReadOnly && openId === item.id) {
          return (
            <div key={item.id} className="rs-card editing">
              <label className="rs-field">Event
                <input value={item.event} placeholder="Event description" onChange={(e) => set({ event: e.target.value })} />
              </label>
              <div className="rs-field-pair">
                <label className="rs-field">Starts
                  <input type="time" value={item.startTime} onChange={(e) => set({ startTime: e.target.value, timeText: "" })} />
                </label>
                <label className="rs-field">Minutes
                  <input
                    type="number" min="0" step="5" inputMode="numeric" value={item.durationMin ?? ""}
                    onChange={(e) => set({ durationMin: toMinutes(e.target.value), durationText: "" })}
                  />
                </label>
              </div>
              {((!item.startTime && item.timeText?.trim()) || (item.durationMin == null && item.durationText?.trim())) && (
                <div className="rs-legacy-hint">
                  was: “{[!item.startTime && item.timeText, item.durationMin == null && item.durationText].filter(Boolean).join(", ")}”
                </div>
              )}
              <label className="rs-field">Who is involved
                <input value={item.involved} placeholder="Bride, MUA" onChange={(e) => set({ involved: e.target.value })} />
              </label>
              <label className="rs-field">Comments
                <textarea rows={2} value={item.comments} onChange={(e) => set({ comments: e.target.value })} />
              </label>
              <div className="rs-card-actions">
                <button className="btn btn-outline" disabled={idx === 0} onClick={() => onMove(idx, idx - 1)}>Move up</button>
                <button className="btn btn-outline" disabled={idx === items.length - 1} onClick={() => onMove(idx, idx + 1)}>Move down</button>
                <button className="btn btn-outline rs-card-delete" onClick={() => onDelete(item.id)}>Delete</button>
                <button className="btn btn-gold" onClick={() => setOpenId(null)}>Done</button>
              </div>
            </div>
          );
        }
        return (
          <div key={item.id} className={`rs-card${state ? ` is-${state}` : ""}`}>
            <div className="rs-card-when">
              <strong>{formatTimeLabel(item.startTime) || item.timeText || "No time"}</strong>
              {length && <span>{length}</span>}
            </div>
            <div className="rs-card-what">
              <div className="rs-card-event">{name}</div>
              {state && <span className={`rs-mark ${state}`}>{state === "now" ? "Now" : "Next"}</span>}
              {item.involved && <div className="rs-card-who">{item.involved}</div>}
              {item.comments && <div className="rs-card-note">{item.comments}</div>}
            </div>
            {!isReadOnly && (
              <button className="btn btn-outline rs-card-edit" aria-label={`Edit ${name}`} onClick={() => setOpenId(item.id)}>Edit</button>
            )}
          </div>
        );
      })}
      {!isReadOnly && <button className="runsheet-add-row" onClick={() => setOpenId(onAdd())}>+ Add item</button>}
    </div>
  );
}
