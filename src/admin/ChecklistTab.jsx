import { useState, useEffect, useRef, useCallback } from "react";
import { isDemoMode } from "../lib/supabase.js";
import { Icon } from "../shared/icons.jsx";
import {
  ASSIGNEES,
  OFFSET_PRESETS,
  REMINDER_PRESETS,
  DEFAULT_CHECKLIST_TEMPLATE,
  buildDefaultChecklist,
  resolveDueDate,
  computeReminderDate,
  isTaskOverdue,
  checklistProgress,
  taskReminders,
  usedCategories,
  matchesCategoryFilter,
  dueDateCommitPatch,
} from "../lib/checklistUtils.js";
import { cleanDueDate, cleanNotes } from "../lib/validation.js";
import { localDateISO } from "../lib/budgetUtils.js";
import { toChecklistCSV } from "../lib/csv.js";
import { coupleName } from "../lib/coupleName.js";
import { formatDay } from "../lib/format.js";
import { usePhone } from "../lib/usePhone.js";
import "./ChecklistTab.css";

/** value coding for the due-offset <select> — HTML select options are always strings. */
const offsetToOptionValue = (days) => (days === null || days === undefined ? "none" : String(days));
const optionValueToOffset = (value) => (value === "none" ? null : Number(value));
// The "Exact date…" mode sits between the dated presets and "No specific
// deadline", so the two lists are rendered separately around it.
const DATED_PRESETS = OFFSET_PRESETS.filter((p) => p.days !== null);
const NO_DEADLINE_PRESET = OFFSET_PRESETS.find((p) => p.days === null);

export default function ChecklistTab({ wedding, onSave, isCouple }) {
  const [items, setItems] = useState([]);
  const [saveStatus, setSaveStatus] = useState("");
  const [remindersOpenId, setRemindersOpenId] = useState(null);
  const isPhone = usePhone();
  const [openId, setOpenId] = useState(null); // on a phone, the one task open to edit
  const [notesOpenId, setNotesOpenId] = useState(null); // per-task remarks panel (#124)
  // null = All, "" = Uncategorized, otherwise a trimmed category name. Not persisted.
  const [categoryFilter, setCategoryFilter] = useState(null);
  // { id, value } | null — in-progress exact-date edit (#120). Committing on
  // every onChange re-sorted the list under the open native picker (moving the
  // row force-committed big jumps) and re-rendered over small in-progress
  // edits, so the value only lands in items on blur/Enter.
  const [dueDateDraft, setDueDateDraft] = useState(null);
  const initialized = useRef(false);
  const saveTimer = useRef(null);
  const statusTimer = useRef(null);

  // Only the status-label timer is cleared on unmount. saveTimer is left to
  // fire so an edit made just before switching tabs still persists (onSave
  // lives in AdminApp, which stays mounted); its setSaveStatus is a no-op.
  useEffect(() => () => clearTimeout(statusTimer.current), []);

  useEffect(() => {
    if (initialized.current || !wedding || !isCouple) return;
    initialized.current = true;
    const existing = Array.isArray(wedding.checklist) ? wedding.checklist : [];
    if (existing.length === 0) {
      const seeded = buildDefaultChecklist();
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setItems(seeded);
      onSave({ checklist: seeded });
    } else {
      setItems(existing);
    }
  }, [wedding, isCouple, onSave]);

  const scheduleSave = useCallback((nextItems) => {
    clearTimeout(saveTimer.current);
    // Also drop a pending "saved"-label reset so it can't wipe the fresh
    // "saving" status of this newer edit.
    clearTimeout(statusTimer.current);
    setSaveStatus("saving");
    saveTimer.current = setTimeout(async () => {
      try {
        const ok = await onSave({ checklist: nextItems });
        setSaveStatus(ok !== false ? "saved" : "");
        if (ok !== false) statusTimer.current = setTimeout(() => setSaveStatus(""), 2000);
      } catch {
        setSaveStatus("");
      }
    }, 800);
  }, [onSave]);

  const updateTask = useCallback((id, patch) => {
    setItems((prev) => {
      const next = prev.map((item) => (item.id === id ? { ...item, ...patch } : item));
      scheduleSave(next);
      return next;
    });
  }, [scheduleSave]);

  const commitDueDateDraft = useCallback(() => {
    if (!dueDateDraft) return;
    updateTask(dueDateDraft.id, dueDateCommitPatch(dueDateDraft.value));
    setDueDateDraft(null);
  }, [dueDateDraft, updateTask]);

  const toggleDone = useCallback((id) => {
    setItems((prev) => {
      const next = prev.map((item) => (item.id === id ? { ...item, done: !item.done } : item));
      scheduleSave(next);
      return next;
    });
  }, [scheduleSave]);

  // Same Blob-download idiom as AdminApp's guest export; the checklist always
  // exports in full, ignoring the category filter.
  const exportChecklistCSV = useCallback(() => {
    const prefix = coupleName(wedding, { sep: "-", fallback: "wedding" })
      .toLowerCase().replace(/\s+/g, "-");
    const blob = new Blob([toChecklistCSV(items, wedding?.wedding_date || null)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${prefix}-checklist.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }, [items, wedding]);

  const addTask = useCallback(() => {
    const newItem = {
      id: crypto.randomUUID(),
      text: "",
      category: "",
      dueOffsetDays: null,
      assignee: "both",
      done: false,
      notes: "",
    };
    setItems((prev) => {
      const next = [...prev, newItem];
      scheduleSave(next);
      return next;
    });
    setOpenId(newItem.id);
  }, [scheduleSave]);

  const deleteTask = useCallback((id) => {
    setItems((prev) => {
      const next = prev.filter((item) => item.id !== id);
      scheduleSave(next);
      return next;
    });
  }, [scheduleSave]);

  // Guard: couple only — placed after all hooks to satisfy rules-of-hooks.
  if (!isCouple) {
    return (
      <div className="empty">
        <div className="empty-icon">🔒</div>
        <div className="empty-text">Checklist — Couple Access Only</div>
        <div className="empty-sub">This section is only visible to the couple.</div>
      </div>
    );
  }

  const weddingDate = wedding?.wedding_date || null;
  const { done, total, pct } = checklistProgress(items);

  // Chip set derives from the categories actually in use (#114); a filter whose
  // category vanished (rename/delete) silently falls back to All at render time.
  const filterCategories = usedCategories(items);
  const hasUncategorized = items.some((item) => matchesCategoryFilter(item, ""));
  const filterValid =
    categoryFilter === null ||
    (categoryFilter === "" ? hasUncategorized : filterCategories.includes(categoryFilter));
  const effectiveFilter = filterValid ? categoryFilter : null;

  const rows = items
    .filter((item) => matchesCategoryFilter(item, effectiveFilter))
    .map((item) => ({ item, dueDate: resolveDueDate(weddingDate, item) }))
    .sort((a, b) => {
      if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (a.dueDate) return -1;
      if (b.dueDate) return 1;
      return 0;
    });

  const categoryOptions = [...new Set([
    ...DEFAULT_CHECKLIST_TEMPLATE.map((t) => t.category),
    ...items.map((t) => t.category).filter(Boolean),
  ])];

  return (
    <div className="checklist-tab">

      <div className="checklist-progress-card">
        <div className="checklist-progress-row">
          <span className="checklist-progress-label">Planning checklist</span>
          <span className="checklist-progress-count">{done} of {total} tasks done{total > 0 ? ` (${pct}%)` : ""}</span>
        </div>
        <div className="checklist-progress-bar">
          <div className={`checklist-progress-fill ${pct === 100 && total > 0 ? "complete" : ""}`} style={{ width: `${pct}%` }} />
        </div>
        {!weddingDate && (
          <div className="checklist-date-note">Set your wedding date in Wedding Page settings to see computed deadlines.</div>
        )}
      </div>

      <div className="checklist-toolbar">
        <div>
          {saveStatus === "saving" && <span className="checklist-save-status">Saving…</span>}
          {saveStatus === "saved" && <span className="checklist-save-status">Saved ✓</span>}
          {isDemoMode && <span className="checklist-demo-note">(demo — data not persisted)</span>}
        </div>
        <div className="checklist-toolbar-actions">
          {items.length > 0 && (
            <button className="checklist-export-btn" onClick={exportChecklistCSV}>
              Export CSV
            </button>
          )}
          <button className="checklist-add-btn" onClick={addTask}>
            <Icon.Plus /> Add task
          </button>
        </div>
      </div>

      {filterCategories.length > 0 && (
        <div className="checklist-filter-row">
          {[
            { value: null, label: "All", count: items.length },
            ...filterCategories.map((category) => ({
              value: category,
              label: category,
              count: items.filter((item) => matchesCategoryFilter(item, category)).length,
            })),
            ...(hasUncategorized
              ? [{
                  value: "",
                  label: "Uncategorized",
                  count: items.filter((item) => matchesCategoryFilter(item, "")).length,
                }]
              : []),
          ].map(({ value, label, count }) => (
            <button
              key={value === null ? "all" : `c:${value}`}
              className={`checklist-filter-chip ${effectiveFilter === value ? "active" : ""}`}
              onClick={() => setCategoryFilter(value)}
            >
              {label} <span className="checklist-filter-count">{count}</span>
            </button>
          ))}
        </div>
      )}

      <datalist id="checklist-categories">
        {categoryOptions.map((c) => <option key={c} value={c} />)}
      </datalist>

      {rows.length === 0 ? (
        <div className="checklist-empty">
          <div className="empty-icon">✅</div>
          <div>No tasks yet — add one to get started.</div>
        </div>
      ) : (
        <div className="checklist-list">
          {rows.map(({ item, dueDate }) => {
            const overdue = isTaskOverdue(dueDate, item.done);
            const isExact = cleanDueDate(item.dueDate) !== null;
            // Reminders need a due anchor: a pinned exact date, or an offset
            // (kept even without a wedding date, matching pre-#110 behavior).
            const hasDueConfig = isExact || (item.dueOffsetDays !== null && item.dueOffsetDays !== undefined);
            const checkbox = (
              <button
                className={`checklist-checkbox ${item.done ? "checked" : ""}`}
                onClick={() => toggleDone(item.id)}
                title={item.done ? "Mark as not done" : "Mark as done"}
                aria-label={`${item.done ? "Mark as not done" : "Mark as done"}: ${item.text || "new task"}`}
              >
                {item.done && <Icon.Check />}
              </button>
            );
            if (isPhone && openId !== item.id) {
              return (
                <div key={item.id} className={`checklist-row ${item.done ? "done" : ""} ${overdue ? "overdue" : ""}`}>
                  {checkbox}
                  <button
                    className="checklist-summary"
                    aria-expanded={false}
                    title="Edit task"
                    onClick={() => setOpenId(item.id)}
                  >
                    <span className={`checklist-summary-text ${item.done ? "done" : ""}`}>{item.text || "New task"}</span>
                    <span className="checklist-summary-meta">
                      {overdue && <span className="checklist-overdue-badge">Overdue</span>}
                      <span>{dueDate ? formatDay(dueDate) : "No date"}</span>
                      <span>{ASSIGNEES.find((a) => a.key === item.assignee)?.label}</span>
                    </span>
                  </button>
                </div>
              );
            }
            return (
              <div key={item.id} className={`checklist-row ${item.done ? "done" : ""} ${overdue ? "overdue" : ""}`}>
                {checkbox}
                <div className="checklist-row-body">
                  <input
                    className={`checklist-text-input ${item.done ? "done" : ""}`}
                    value={item.text}
                    placeholder="Task description"
                    aria-label="Task"
                    onChange={(e) => updateTask(item.id, { text: e.target.value })}
                  />
                  <div className="checklist-row-meta">
                    <input
                      className="checklist-category-input"
                      list="checklist-categories"
                      value={item.category}
                      placeholder="Category"
                      aria-label={`Category for ${item.text || "new task"}`}
                      onChange={(e) => updateTask(item.id, { category: e.target.value })}
                    />
                    <div className="checklist-assignee-group">
                      {ASSIGNEES.map((a) => (
                        <button
                          key={a.key}
                          aria-pressed={item.assignee === a.key}
                          className={`checklist-assignee-pill ${item.assignee === a.key ? "active" : ""}`}
                          onClick={() => updateTask(item.id, { assignee: a.key })}
                        >
                          {a.label}
                        </button>
                      ))}
                    </div>
                    <select
                      className="checklist-due-select"
                      aria-label={`When to do ${item.text || "new task"}`}
                      value={isExact ? "exact" : offsetToOptionValue(item.dueOffsetDays)}
                      onChange={(e) => {
                        const value = e.target.value;
                        if (value === "exact") {
                          // Pin to the currently-resolved date (else today) so exact
                          // mode always holds a valid date — autosave never persists
                          // a blank. Reminders re-anchor automatically.
                          updateTask(item.id, { dueDate: dueDate ?? localDateISO(), dueOffsetDays: null });
                        } else if (value === "none") {
                          // No due date ⇒ no anchor for reminders: clear all in one
                          // patch so a single save round-trip keeps them consistent.
                          updateTask(item.id, { dueOffsetDays: null, dueDate: null, reminders: [] });
                        } else {
                          updateTask(item.id, { dueOffsetDays: optionValueToOffset(value), dueDate: null });
                        }
                      }}
                    >
                      {DATED_PRESETS.map((p) => (
                        <option key={p.label} value={offsetToOptionValue(p.days)}>{p.label}</option>
                      ))}
                      <option value="exact">Exact date…</option>
                      <option value="none">{NO_DEADLINE_PRESET.label}</option>
                    </select>
                    {isExact && (
                      <input
                        type="date"
                        className="checklist-due-date-input"
                        aria-label={`Due date for ${item.text || "new task"}`}
                        value={dueDateDraft?.id === item.id ? dueDateDraft.value : item.dueDate}
                        onChange={(e) => setDueDateDraft({ id: item.id, value: e.target.value })}
                        onBlur={commitDueDateDraft}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") e.currentTarget.blur();
                        }}
                      />
                    )}
                    {dueDate && (
                      <span
                        className="checklist-due-date"
                        title={isExact ? "Pinned to this exact date — won't move if the wedding date changes" : undefined}
                      >
                        Due {formatDay(dueDate)}{isExact ? " 📌" : ""}
                      </span>
                    )}
                    {overdue && <span className="checklist-overdue-badge">Overdue</span>}
                    {hasDueConfig && (
                      <button
                        className={`checklist-reminder-toggle ${taskReminders(item).length > 0 ? "active" : ""}`}
                        onClick={() => setRemindersOpenId((prev) => (prev === item.id ? null : item.id))}
                        title="Email reminders for this task"
                      >
                        <Icon.Bell />
                        {taskReminders(item).length > 0 ? taskReminders(item).length : ""}
                      </button>
                    )}
                    <button
                      className={`checklist-reminder-toggle ${item.notes?.trim() ? "active" : ""}`}
                      onClick={() => setNotesOpenId((prev) => (prev === item.id ? null : item.id))}
                      title="Remarks for this task"
                    >
                      <Icon.Edit />
                    </button>
                  </div>
                  {notesOpenId === item.id && (
                    <div className="checklist-notes-panel">
                      <textarea
                        className="checklist-notes-input"
                        rows={2}
                        maxLength={500}
                        placeholder="Remarks — vendor contacts, decisions, things to remember…"
                        value={item.notes ?? ""}
                        onChange={(e) => updateTask(item.id, { notes: e.target.value })}
                        onBlur={(e) => {
                          // Trim on commit only (typing mid-sentence needs trailing spaces);
                          // maxLength already enforces the 500 cap live.
                          const cleaned = cleanNotes(e.target.value);
                          if (cleaned !== (item.notes ?? "")) updateTask(item.id, { notes: cleaned });
                        }}
                      />
                    </div>
                  )}
                  {remindersOpenId === item.id && hasDueConfig && (
                    <div className="checklist-reminders-panel">
                      {taskReminders(item).map((r) => {
                        const preset = REMINDER_PRESETS.find((p) => p.days === r.offsetDays);
                        const label = preset ? preset.label : `${-r.offsetDays} days before due`;
                        const fireDate = computeReminderDate(dueDate, r.offsetDays);
                        return (
                          <span key={r.id} className="checklist-reminder-chip">
                            {label}
                            {fireDate && <span className="checklist-reminder-chip-date">{formatDay(fireDate)}</span>}
                            <button
                              className="checklist-reminder-remove"
                              onClick={() => updateTask(item.id, { reminders: taskReminders(item).filter((x) => x.id !== r.id) })}
                              title="Remove reminder"
                            >
                              ×
                            </button>
                          </span>
                        );
                      })}
                      {(() => {
                        const used = new Set(taskReminders(item).map((r) => r.offsetDays));
                        const available = REMINDER_PRESETS.filter((p) => !used.has(p.days));
                        if (available.length === 0) return null;
                        return (
                          <select
                            className="checklist-reminder-add"
                            value=""
                            onChange={(e) => {
                              if (e.target.value === "") return;
                              // The id minted here is the reminder's permanent identity —
                              // the cron's sent-log dedups on it, so it must never change.
                              updateTask(item.id, {
                                reminders: [
                                  ...taskReminders(item),
                                  { id: crypto.randomUUID(), offsetDays: Number(e.target.value) },
                                ],
                              });
                            }}
                          >
                            <option value="">+ Add reminder…</option>
                            {available.map((p) => (
                              <option key={p.label} value={String(p.days)}>{p.label}</option>
                            ))}
                          </select>
                        );
                      })()}
                      <span className="checklist-reminder-note">
                        Emailed to the host on the day{taskReminders(item).length === 0 ? " — add one to get notified" : ""}
                      </span>
                    </div>
                  )}
                </div>
                <button className="checklist-del-btn" onClick={() => deleteTask(item.id)} title="Delete task">
                  <Icon.Trash />{isPhone && " Delete"}
                </button>
                {isPhone && <button className="btn btn-gold" onClick={() => setOpenId(null)}>Done</button>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
