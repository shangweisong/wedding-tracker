import { useState, useEffect, useRef, useCallback } from "react";
import { isDemoMode } from "../lib/supabase.js";
import { upgradeRunsheet, formatTimeLabel } from "../lib/runsheetTime.js";
import RunsheetGantt from "../shared/RunsheetGantt.jsx";
import "./RunsheetTab.css";

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3,6 5,6 21,6"/>
      <path d="M19,6l-1,14a2,2,0,0,1-2,2H8a2,2,0,0,1-2-2L5,6"/>
      <path d="M10,11v6"/><path d="M14,11v6"/>
      <path d="M9,6V4a1,1,0,0,1,1-1h4a1,1,0,0,1,1,1V6"/>
    </svg>
  );
}

export default function RunsheetTab({ wedding, onSave, showToast, isReadOnly }) {
  const [items, setItems] = useState([]);
  const [published, setPublished] = useState(false);
  const [saveStatus, setSaveStatus] = useState("");
  const [rsView, setRsView] = useState("list"); // "list" | "gantt" (#121)
  const [dragIdx, setDragIdx] = useState(null);
  const [overIdx, setOverIdx] = useState(null);
  const initialized = useRef(false);
  const saveTimer = useRef(null);
  const statusTimer = useRef(null);

  // Only the status-label timer is cleared on unmount. saveTimer is left to
  // fire so an edit made just before switching tabs still persists (onSave
  // lives in AdminApp, which stays mounted); its setSaveStatus is a no-op.
  useEffect(() => () => clearTimeout(statusTimer.current), []);

  useEffect(() => {
    if (initialized.current || !wedding) return;
    initialized.current = true;
    // Legacy free-text time/duration upgrade happens in memory on read (#121);
    // the structured shape persists naturally on the couple's next edit.
    setItems(upgradeRunsheet(wedding.runsheet));
    setPublished(wedding.is_runsheet_published ?? false);
  }, [wedding]);

  const scheduleSave = useCallback((nextItems, nextPublished) => {
    clearTimeout(saveTimer.current);
    // Also drop a pending "saved"-label reset so it can't wipe the fresh
    // "saving" status of this newer edit.
    clearTimeout(statusTimer.current);
    setSaveStatus("saving");
    saveTimer.current = setTimeout(async () => {
      try {
        const ok = await onSave({ runsheet: nextItems, is_runsheet_published: nextPublished });
        setSaveStatus(ok !== false ? "saved" : "");
        if (ok !== false) {
          statusTimer.current = setTimeout(() => setSaveStatus(""), 2000);
        }
      } catch {
        setSaveStatus("");
      }
    }, 800);
  }, [onSave]);

  const updateField = useCallback((id, patch) => {
    setItems((prev) => {
      const next = prev.map((item) => item.id === id ? { ...item, ...patch } : item);
      scheduleSave(next, published);
      return next;
    });
  }, [published, scheduleSave]);

  const addRow = useCallback(() => {
    const newItem = {
      id: crypto.randomUUID(), event: "", involved: "", comments: "",
      startTime: "", durationMin: null, timeText: "", durationText: "",
    };
    setItems((prev) => {
      const next = [...prev, newItem];
      scheduleSave(next, published);
      return next;
    });
  }, [published, scheduleSave]);

  const deleteRow = useCallback((id) => {
    setItems((prev) => {
      const next = prev.filter((item) => item.id !== id);
      scheduleSave(next, published);
      return next;
    });
  }, [published, scheduleSave]);

  const togglePublished = useCallback(() => {
    setPublished((prev) => {
      const next = !prev;
      scheduleSave(items, next);
      return next;
    });
  }, [items, scheduleSave]);

  const copyShareLink = useCallback(() => {
    if (!wedding?.slug) {
      showToast("Set a wedding URL slug first in Wedding Page settings");
      return;
    }
    const url = `${window.location.origin}/runsheet/${wedding.slug}`;
    navigator.clipboard.writeText(url).then(
      () => showToast("Share link copied to clipboard"),
      () => showToast("Could not copy — link: " + url),
    );
  }, [wedding, showToast]);

  const onDragStart = useCallback((e, idx) => {
    if (isReadOnly) return;
    setDragIdx(idx);
    e.dataTransfer.effectAllowed = "move";
  }, [isReadOnly]);

  const onDragOver = useCallback((e, idx) => {
    e.preventDefault();
    setOverIdx(idx);
  }, []);

  const onDrop = useCallback((e, idx) => {
    e.preventDefault();
    if (dragIdx === null || dragIdx === idx) {
      setDragIdx(null); setOverIdx(null);
      return;
    }
    setItems((prev) => {
      const next = [...prev];
      const [moved] = next.splice(dragIdx, 1);
      next.splice(idx, 0, moved);
      scheduleSave(next, published);
      return next;
    });
    setDragIdx(null); setOverIdx(null);
  }, [dragIdx, published, scheduleSave]);

  const onDragEnd = useCallback(() => {
    setDragIdx(null); setOverIdx(null);
  }, []);

  return (
    <div className="runsheet-tab">

      <div className="runsheet-toolbar">
        <div className="runsheet-toolbar-left">
          <div className="rs-view-toggle">
            <button
              className={`rs-view-btn ${rsView === "list" ? "active" : ""}`}
              onClick={() => setRsView("list")}
            >
              List
            </button>
            <button
              className={`rs-view-btn ${rsView === "gantt" ? "active" : ""}`}
              onClick={() => setRsView("gantt")}
            >
              Gantt
            </button>
          </div>
          {isReadOnly && <span className="runsheet-readonly-badge">View only</span>}
          {saveStatus === "saving" && <span className="runsheet-save-status">Saving…</span>}
          {saveStatus === "saved" && <span className="runsheet-save-status">Saved ✓</span>}
          {isDemoMode && <span className="runsheet-demo-note">(demo — data not persisted)</span>}
        </div>
        {!isReadOnly && (
          <div className="runsheet-toolbar-right">
            <div className="rs-publish-row">
              <label className="rs-toggle" title={published ? "Runsheet is public" : "Runsheet is private"}>
                <input type="checkbox" aria-label="Publish runsheet" checked={published} onChange={togglePublished} />
                <span className="rs-toggle-slider" />
              </label>
              <span className="rs-publish-label">{published ? "Published" : "Private"}</span>
            </div>
            <button className="runsheet-share-btn" onClick={copyShareLink}>
              Copy share link
            </button>
          </div>
        )}
      </div>

      {rsView === "gantt" ? (
        <div className="rs-gantt-wrap">
          <RunsheetGantt items={items} />
        </div>
      ) : (
      <div className="runsheet-table-wrap">
        <table className="runsheet-table">
          <colgroup>
            {!isReadOnly && <col className="rs-col-drag" />}
            <col className="rs-col-time" />
            <col className="rs-col-event" />
            <col className="rs-col-duration" />
            <col className="rs-col-involved" />
            <col className="rs-col-comments" />
            {!isReadOnly && <col className="rs-col-del" />}
          </colgroup>
          <thead>
            <tr>
              {!isReadOnly && <th className="rs-th-drag" />}
              <th>Time</th>
              <th>Event</th>
              <th>Duration (min)</th>
              <th>Involved</th>
              <th>Comments</th>
              {!isReadOnly && <th className="rs-th-del" />}
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && isReadOnly ? (
              <tr>
                <td colSpan={5}>
                  <div className="rs-empty-readonly">
                    <div className="rs-empty-icon">📋</div>
                    <div className="rs-empty-text">No runsheet items yet</div>
                  </div>
                </td>
              </tr>
            ) : items.map((item, idx) => (
              <tr
                key={item.id}
                className={[dragIdx === idx ? "dragging" : "", overIdx === idx && dragIdx !== idx ? "drag-over" : ""].filter(Boolean).join(" ")}
                draggable={!isReadOnly}
                onDragStart={!isReadOnly ? (e) => onDragStart(e, idx) : undefined}
                onDragOver={!isReadOnly ? (e) => onDragOver(e, idx) : undefined}
                onDrop={!isReadOnly ? (e) => onDrop(e, idx) : undefined}
                onDragEnd={!isReadOnly ? onDragEnd : undefined}
              >
                {!isReadOnly && (
                  <td>
                    <div className="rs-drag" title="Drag to reorder">⠿</div>
                  </td>
                )}
                <td>
                  {isReadOnly ? (
                    <span className="rs-ro-cell">{formatTimeLabel(item.startTime) || item.timeText}</span>
                  ) : (
                    <>
                      <input
                        type="time"
                        aria-label={`Start time of ${item.event || "new item"}`}
                        className="rs-cell-input"
                        value={item.startTime}
                        onChange={(e) => updateField(item.id, { startTime: e.target.value, timeText: "" })}
                      />
                      {!item.startTime && item.timeText?.trim() && (
                        <div className="rs-legacy-hint" title="Couldn't auto-convert — pick the time above">
                          was: “{item.timeText}”
                        </div>
                      )}
                    </>
                  )}
                </td>
                <td>
                  <textarea
                    className="rs-cell-input"
                    rows={2}
                    value={item.event}
                    placeholder="Event description"
                    aria-label="Event"
                    readOnly={isReadOnly}
                    onChange={isReadOnly ? undefined : (e) => updateField(item.id, { event: e.target.value })}
                  />
                </td>
                <td>
                  {isReadOnly ? (
                    <span className="rs-ro-cell">
                      {item.durationMin != null ? `${item.durationMin} min` : item.durationText}
                    </span>
                  ) : (
                    <>
                      <input
                        type="number"
                        min="0"
                        step="5"
                        aria-label={`Minutes for ${item.event || "new item"}`}
                        className="rs-cell-input"
                        value={item.durationMin ?? ""}
                        placeholder="mins"
                        onChange={(e) => {
                          const n = e.target.value === "" ? null : Number(e.target.value);
                          updateField(item.id, {
                            durationMin: Number.isFinite(n) && n > 0 ? Math.round(n) : null,
                            durationText: "",
                          });
                        }}
                      />
                      {item.durationMin == null && item.durationText?.trim() && (
                        <div className="rs-legacy-hint" title="Couldn't auto-convert — enter minutes above">
                          was: “{item.durationText}”
                        </div>
                      )}
                    </>
                  )}
                </td>
                <td>
                  <textarea
                    className="rs-cell-input"
                    rows={2}
                    value={item.involved}
                    placeholder="Bride, MUA"
                    aria-label={`Who is involved in ${item.event || "new item"}`}
                    readOnly={isReadOnly}
                    onChange={isReadOnly ? undefined : (e) => updateField(item.id, { involved: e.target.value })}
                  />
                </td>
                <td>
                  <textarea
                    className="rs-cell-input"
                    rows={2}
                    value={item.comments}
                    placeholder="Additional notes…"
                    aria-label={`Comments on ${item.event || "new item"}`}
                    readOnly={isReadOnly}
                    onChange={isReadOnly ? undefined : (e) => updateField(item.id, { comments: e.target.value })}
                  />
                </td>
                {!isReadOnly && (
                  <td>
                    <button className="rs-del-btn" onClick={() => deleteRow(item.id)} title="Delete row" aria-label={`Delete ${item.event || "row"}`}>
                      <TrashIcon />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {!isReadOnly && (
          <button className="runsheet-add-row" onClick={addRow}>
            + Add row
          </button>
        )}
      </div>
      )}
    </div>
  );
}
