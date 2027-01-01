import { useState } from "react";
import { EnvelopeSimple, LinkSimple, Printer, QrCode, Trash } from "@phosphor-icons/react";
import DuplicatesPanel from "./DuplicatesPanel.jsx";
import DietaryPanel from "./DietaryPanel.jsx";
import InvitationLog from "./InvitationLog.jsx";
import QrCodeModal from "./QrCodeModal.jsx";
import QrPrintSheet from "./QrPrintSheet.jsx";
import InviteModal from "./InviteModal.jsx";
import { aggregateEventStats } from "../lib/eventStats.js";
import { eventAnswers, rsvpFieldLocks, rsvpEditPatch } from "../lib/eventEdit.js";
import { dietaryList } from "../lib/dietaryNotes.js";
import { guestNameMatches } from "../lib/guestSearch.js";
import { mealOptions } from "../lib/mealOptions.js";
import { byParty } from "../lib/partyOrder.js";
import { toggleId, pruneSelection, resolveDeletion, selectedGuests } from "../lib/guestSelection.js";
import { buildRsvpLink } from "../lib/rsvpLink.js";
import { MAX_NOTES, cleanNotes } from "../lib/validation.js";
import { usePhone } from "../lib/usePhone.js";
import { Icon } from "../shared/icons.jsx";
import MoreMenu from "../shared/MoreMenu.jsx";
import "./RsvpTab.css";

// Includes the opt-in playful options (#42) unconditionally so helpers can see
// and set them regardless of the couple's public-form toggle.
const RELATIONSHIP_OPTIONS = [
  ["", "Not set"], ["family", "Family"], ["colleagues", "Colleagues"],
  ["friends", "Friends"], ["other", "Other"], ["complicated", "It's complicated 😅"],
];
const FRIEND_SUBGROUP_OPTIONS = [
  ["", "Not set"], ["army", "Army / NS"], ["primary_school", "Primary School"],
  ["secondary_school", "Secondary School"], ["tertiary", "JC / Poly"],
  ["university", "University"], ["other", "Other"], ["secret", "😏 It's a secret"],
];
const SPEECH_OPTIONS = [["", "Not set"], ["yes", "Yes"], ["no", "No"]];
const PARTY_OPTIONS = [
  ["", "Not set"], ["bride", "Bride"], ["groom", "Groom"],
];

export default function RsvpTab({
  guests, wedding = null, onUpdate, onDelete, onBulkDelete, showToast,
  enableSmartRsvp = false, events = [], eventRsvps = [], primaryMealEventId = null,
  onMarkInvitationsSent, invitationLogReady = true, onSetEventResponse,
  duplicates = [], onMergeGuests, onDismissDuplicate, onSaveContentTranslations,
}) {
  // A phone shows one part at a time; a wider screen shows both.
  const isPhone = usePhone();
  const [part, setPart] = useState("guests"); // "guests" | "overview"
  const showGuests = !isPhone || part === "guests";
  const showOverview = !isPhone || part === "overview";
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [partyFilter, setPartyFilter] = useState("all");
  const [editingId, setEditingId] = useState(null);
  const [moreId, setMoreId] = useState(null); // row showing its less-used buttons
  const [editForm, setEditForm] = useState({});
  const [savingId, setSavingId] = useState(null);
  const [qrTarget, setQrTarget] = useState(null); // { url, title, filename }
  const [showQrSheet, setShowQrSheet] = useState(false);
  const [inviteTarget, setInviteTarget] = useState(null); // { guest, filename }; guest null = general
  const [rawSelected, setRawSelected] = useState(() => new Set()); // guest ids ticked for deletion

  // Plus-ones (#38) are their own child guest rows. Responder stats count only
  // primaries (the invitations); headcount counts every confirmed body.
  const primaries = guests.filter((g) => !g.primary_guest_id);

  const activeEvents = (events || []).filter((e) => e.is_active !== false);
  // Every guest's answer per event, from their RSVP details.
  const answers = enableSmartRsvp ? eventAnswers(guests, events, eventRsvps, primaryMealEventId) : new Map();

  // Per-event stats + the meal-event misconfiguration warning (#78, Phase 6).
  const showEventStats = enableSmartRsvp && activeEvents.length > 0;
  const eventStats = showEventStats ? aggregateEventStats(activeEvents, answers) : [];
  const servesMeal = (ev) => !!ev && (ev.requires_meal || ev.id === primaryMealEventId);
  // One set of meal numbers: the event cards own them once an event has a meal.
  const eventsOwnMeals = showEventStats && activeEvents.some(servesMeal);
  const mealEventMissing = enableSmartRsvp
    && activeEvents.some((e) => e.requires_meal)
    && !primaryMealEventId;
  const confirmed = primaries.filter((g) => g.rsvp_status === "confirmed");
  const declined = primaries.filter((g) => g.rsvp_status === "declined");
  const pending = primaries.filter((g) => g.rsvp_status === "pending");
  const headcount = guests.filter((g) => g.rsvp_status === "confirmed").length;

  // Look-up for labelling indented child rows.
  const nameById = Object.fromEntries(guests.map((g) => [g.id, g.name]));

  const mealCounts = confirmed.reduce((acc, g) => {
    const m = g.meal_choice?.trim() || "Not set";
    acc[m] = (acc[m] || 0) + 1;
    return acc;
  }, {});

  const eventRowsFor = (g) => (onSetEventResponse && answers.get(g.id)) || [];

  const searched = guests
    .filter((g) => guestNameMatches(g, search))
    .filter((g) => partyFilter === "all" || (g.party || "") === partyFilter);
  const filtered = searched
    // Keep the row being edited: an event answer can move it out of the filter.
    .filter((g) => statusFilter === "all" || g.rsvp_status === statusFilter || g.id === editingId)
    .sort(byParty(guests));
  const shownIds = new Set(filtered.map((g) => g.id));

  // Multi-select deletion (#178). Derived, not stored: the 5s poll can drop a
  // row out from under a live selection, and a stale id would inflate the
  // count and produce a no-op delete.
  const selected = pruneSelection(rawSelected, guests);
  const { removedIds } = resolveDeletion(selected, guests);
  // Select-all covers the *filtered* rows only — what you see is what you tick.
  const allFilteredSelected = filtered.length > 0 && filtered.every((g) => selected.has(g.id));
  const someFilteredSelected = filtered.some((g) => selected.has(g.id));

  const toggleGuest = (id) => setRawSelected((prev) => toggleId(pruneSelection(prev, guests), id));

  const toggleAllFiltered = () => {
    setRawSelected((prev) => {
      const next = pruneSelection(prev, guests);
      // Recomputed from `next`, not the render closure, so two clicks batched
      // into one update can't read a stale "all selected".
      const allSelected = filtered.length > 0 && filtered.every((g) => next.has(g.id));
      // Deselect only the filtered rows — a selection made under a different
      // filter stays intact.
      filtered.forEach((g) => (allSelected ? next.delete(g.id) : next.add(g.id)));
      return next;
    });
  };

  // Hand over what was *ticked*, not resolveDeletion's collapsed roots — the
  // modal's count, copy and typed-DELETE gate all key off this list, and a
  // ticked plus-one whose primary is also ticked would otherwise vanish from
  // it and make a 2-row delete look like a single-guest one. deleteGuests()
  // re-derives the roots it actually deletes.
  const deleteSelected = () => {
    const picked = selectedGuests(selected, guests);
    if (picked.length === 0) return;
    onBulkDelete(picked, () => setRawSelected(new Set()));
  };

  const startEdit = (g) => {
    setEditingId(g.id);
    setEditForm({
      rsvp_status: g.rsvp_status || "pending",
      meal_choice: g.meal_choice || "",
      dietary_notes: g.dietary_notes || "",
      relationship_group: g.relationship_group || "",
      friend_subgroup: g.friend_subgroup || "",
      party: g.party || "",
      email: g.email || "",
      wants_to_speak: g.wants_to_speak || "",
    });
  };

  const saveEdit = async (g) => {
    const locks = rsvpFieldLocks(eventRowsFor(g), primaryMealEventId);
    const patch = rsvpEditPatch(editForm, g, locks);
    setSavingId(g.id);
    try {
      const ok = await onUpdate(g.id, patch);
      if (ok === false) return; // save failed — keep editor open; error toast already shown
      setEditingId(null);
      showToast("RSVP updated");
    } finally {
      setSavingId(null);
    }
  };

  const copyLink = async (g) => {
    const url = buildRsvpLink(window.location.origin, g.rsvp_token);
    try {
      await navigator.clipboard.writeText(url);
      showToast("RSVP link copied");
    } catch {
      showToast("Copy failed — check browser clipboard permissions");
    }
  };

  // QR codes for physical invites (#155). Tokens are couple-only data (helper
  // projections and DEMO_GUESTS have none), so personalized QR actions simply
  // don't render without one — the generic /rsvp QR is public and always safe.
  const fileSlug = (name) =>
    name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "guest";
  const showGuestQr = (g) =>
    setQrTarget({
      url: buildRsvpLink(window.location.origin, g.rsvp_token),
      title: g.name,
      filename: `rsvp-qr-${fileSlug(g.name)}.png`,
    });
  const showGenericQr = () =>
    setQrTarget({
      url: buildRsvpLink(window.location.origin),
      title: "Generic RSVP link",
      filename: "rsvp-qr-generic.png",
    });
  const showInvite = (g) =>
    setInviteTarget({
      guest: g,
      filename: g ? `wedding-invite-${fileSlug(g.name)}.png` : "wedding-invite-general.png",
    });
  const anyTokens = primaries.some((g) => g.rsvp_token);

  return (
    <>
      <div className="rsvp-tab">
        {/* Open-RSVP near-duplicates awaiting the couple's decision. Renders
            nothing when there are none, which is the normal state. */}
        <DuplicatesPanel
          candidates={duplicates}
          guests={guests}
          events={activeEvents}
          eventRsvps={eventRsvps}
          onMerge={onMergeGuests}
          onDismiss={onDismissDuplicate}
        />

        {/* Meal-event misconfiguration warning (#78, Phase 6) */}
        {mealEventMissing && (
          <div className="rsvp-warn-banner">
            ⚠️ Smart RSVP is on and an event collects a meal, but no “meal choice comes from”
            event is designated in Wedding Setup — guest meal choices won’t feed seating &amp; catering
            until you pick one.
          </div>
        )}

        {isPhone && (
          <div className="rsvp-parts" role="group" aria-label="Show">
            <button className="rsvp-part" aria-pressed={part === "guests"} onClick={() => setPart("guests")}>Guest list</button>
            <button className="rsvp-part" aria-pressed={part === "overview"} onClick={() => setPart("overview")}>Totals and notes</button>
          </div>
        )}

        {/* A record of who has been sent an invitation; no effect on RSVPs or counts */}
        {showOverview && onMarkInvitationsSent && (
          <InvitationLog
            guests={primaries}
            available={invitationLogReady}
            onMarkSent={onMarkInvitationsSent}
          />
        )}

        {/* Per-event stats (#78, Phase 6) */}
        {showOverview && showEventStats && (
          <div>
            <div className="rsvp-section-label">Per-event attendance</div>
            <div className="rsvp-evstats">
              {eventStats.map((s) => {
                const ev = activeEvents.find((e) => e.id === s.eventId);
                return (
                  <div key={s.eventId} className="rsvp-evstat-card">
                    <div className="rsvp-evstat-name">
                      {s.name || "Untitled"}
                      {ev?.start_time && <span className="rsvp-evstat-time">{String(ev.start_time).slice(0, 5)}</span>}
                    </div>
                    {ev?.audience_groups?.length > 0 && (
                      <div className="rsvp-evstat-base">Asked: {ev.audience_groups.join(", ")}</div>
                    )}
                    <div className="rsvp-evstat-nums">
                      <div>
                        <div className="rsvp-evstat-num green">{s.confirmed}</div>
                        <div className="rsvp-evstat-numlabel">Coming</div>
                      </div>
                      <div>
                        <div className="rsvp-evstat-num red">{s.declined}</div>
                        <div className="rsvp-evstat-numlabel">Declined</div>
                      </div>
                      <div>
                        <div className="rsvp-evstat-num gold">{s.pending}</div>
                        <div className="rsvp-evstat-numlabel">Pending</div>
                      </div>
                    </div>
                    {servesMeal(ev) && s.confirmed > 0 && (
                      <div className="rsvp-evstat-meals">
                        {Object.entries(s.mealCounts).map(([m, c]) => (
                          <span key={m} className="rsvp-meal-chip">{m}: {c}</span>
                        ))}
                        {s.mealsNotSet > 0 && <span className="rsvp-meal-chip">Not set: {s.mealsNotSet}</span>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Stats */}
        {showOverview && (
        <div className="rsvp-stats-grid">
          <div className="rsvp-stat-card">
            <div className="rsvp-stat-big">{primaries.length}</div>
            <div className="rsvp-stat-label">Total Invited</div>
          </div>
          <div className="rsvp-stat-card">
            <div className="rsvp-stat-big green">{confirmed.length}</div>
            <div className="rsvp-stat-label">Confirmed</div>
            <div className="rsvp-stat-sub">Headcount: {headcount}</div>
            {!eventsOwnMeals && Object.keys(mealCounts).length > 0 && (
              <div className="rsvp-meal-row">
                {Object.entries(mealCounts).map(([m, c]) => (
                  <span key={m} className="rsvp-meal-chip">
                    {m}: {c}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="rsvp-stat-card">
            <div className="rsvp-stat-big red">{declined.length}</div>
            <div className="rsvp-stat-label">Declined</div>
          </div>
          <div className="rsvp-stat-card">
            <div className="rsvp-stat-big">{pending.length}</div>
            <div className="rsvp-stat-label">Awaiting Reply</div>
            <div className="rsvp-stat-sub">
              {primaries.length > 0
                ? Math.round(((primaries.length - pending.length) / primaries.length) * 100)
                : 0}
              % responded
            </div>
          </div>
        </div>
        )}

        {showOverview && <DietaryPanel entries={dietaryList(guests, answers, primaryMealEventId)} />}

        {showGuests && <>
        {/* Filters */}
        <div className="rsvp-filters">
          <div className="rsvp-search-wrap">
            <Icon.Search />
            <input
              className="rsvp-search-input"
              type="search"
              aria-label="Search guest names"
              placeholder="Search names…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {isPhone && (
            <MoreMenu
              label="Invites and QR codes"
              className="rsvp-btn rsvp-btn-link rsvp-more-btn"
              items={[
                { key: "qr", label: "RSVP QR code", onSelect: showGenericQr },
                { key: "invite", label: "General invite", onSelect: () => showInvite(null) },
                anyTokens && { key: "sheet", label: "Print QR sheet", onSelect: () => setShowQrSheet(true) },
              ]}
            />
          )}
          <div className="rsvp-filter-tabs">
            {[
              ["all", "All"],
              ["confirmed", isPhone ? "Coming" : "Confirmed"],
              ["declined", "Declined"],
              ["pending", "Pending"],
            ].map(([k, l]) => (
              <button
                key={k}
                className={`rsvp-filter-tab ${statusFilter === k ? "active" : ""}`}
                aria-pressed={statusFilter === k}
                onClick={() => setStatusFilter(k)}
              >
                {isPhone && (
                  <span className="rsvp-filter-num">
                    {k === "all" ? searched.length : searched.filter((g) => g.rsvp_status === k).length}
                  </span>
                )}
                {l}
              </button>
            ))}
          </div>
          <select
            className="rsvp-party-select"
            aria-label="Side"
            value={partyFilter}
            onChange={(e) => setPartyFilter(e.target.value)}
          >
            <option value="all">All guests</option>
            <option value="bride">Bride side</option>
            <option value="groom">Groom side</option>
          </select>
          {!isPhone && <>
          <button
            className="rsvp-btn rsvp-btn-link"
            onClick={showGenericQr}
            title="QR code for the generic RSVP link"
          >
            <QrCode aria-hidden="true" /> RSVP QR
          </button>
          <button
            className="rsvp-btn rsvp-btn-link"
            onClick={() => showInvite(null)}
            title="Digital invite for anyone, with your wedding site QR"
          >
            <EnvelopeSimple aria-hidden="true" /> General invite
          </button>
          {anyTokens && (
            <button
              className="rsvp-btn rsvp-btn-link"
              onClick={() => setShowQrSheet(true)}
              title="Printable sheet of every guest's personalized RSVP QR"
            >
              <Printer aria-hidden="true" /> Print QR sheet
            </button>
          )}
          </>}
          {filtered.length > 0 && (
            <label className="rsvp-selectall" title="Select every guest in the current filter">
              <input
                type="checkbox"
                className="rsvp-select-box"
                checked={allFilteredSelected}
                ref={(el) => {
                  // Partial selection reads as "some of these", not "none".
                  if (el) el.indeterminate = someFilteredSelected && !allFilteredSelected;
                }}
                onChange={toggleAllFiltered}
              />
              Select all
            </label>
          )}
          <span className="rsvp-filter-count">
            {filtered.length} guest{filtered.length !== 1 ? "s" : ""}
          </span>
        </div>

        {/* Bulk actions (#178) — only once something is ticked, and only if
            the parent can act on it. Gate
            the UI on the callback rather than defaulting it to a no-op, so a
            caller that forgets it gets no button instead of a dead one. */}
        {selected.size > 0 && onBulkDelete && (
          <div className="rsvp-bulkbar">
            <span className="rsvp-bulkbar-count">
              {selected.size} selected
              {removedIds.length > selected.size &&
                ` · removes ${removedIds.length} rows with plus-ones`}
            </span>
            <button
              className="rsvp-btn rsvp-bulkbar-delete"
              onClick={deleteSelected}
            >
              <Trash aria-hidden="true" /> Delete selected
            </button>
            <button
              className="rsvp-btn rsvp-btn-cancel"
              onClick={() => setRawSelected(new Set())}
            >
              Clear
            </button>
          </div>
        )}

        {/* List */}
        <div className="rsvp-list">
          {filtered.length === 0 ? (
            <div className="rsvp-empty">No guests match this filter</div>
          ) : (
            filtered.map((g) => {
              const evRows = editingId === g.id ? eventRowsFor(g) : [];
              const locks = rsvpFieldLocks(evRows, primaryMealEventId);
              const rowClass = [
                "rsvp-row",
                shownIds.has(g.primary_guest_id) && "rsvp-row-additional",
                selected.has(g.id) && "selected",
              ].filter(Boolean).join(" ");
              return (
              <div key={g.id} className={rowClass}>
                <div className="rsvp-row-main">
                  <input
                    type="checkbox"
                    className="rsvp-select-box"
                    checked={selected.has(g.id)}
                    onChange={() => toggleGuest(g.id)}
                    aria-label={`Select ${g.name} for deletion`}
                  />
                  <div className="rsvp-name-col">
                    <div className="rsvp-guest-name">{g.name}</div>
                    <div className="rsvp-guest-meta">
                      {g.primary_guest_id
                        ? `↳ additional guest of ${nameById[g.primary_guest_id] || "a guest"}`
                        : [
                            // Open-RSVP self-registration (#126): surface it so the
                            // couple can cross-check names they didn't pre-populate.
                            g.self_registered ? "🆕 self-registered" : null,
                            g.party ? `${g.party} side` : null,
                            g.wants_to_speak === "yes" ? "🎤 speech" : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                    </div>
                  </div>
                  <span
                    className={`rsvp-status-badge rsvp-status-${g.rsvp_status || "pending"}`}
                  >
                    {g.rsvp_status || "pending"}
                  </span>
                  <span
                    className="rsvp-meal-col"
                    title={g.meal_choice?.trim() || undefined}
                  >
                    {g.meal_choice?.trim() ||
                      (g.rsvp_status === "confirmed" ? "No meal set" : "—")}
                  </span>
                  <div className="rsvp-row-actions">
                    {!g.primary_guest_id && g.rsvp_token && (
                      <button
                        className="rsvp-btn rsvp-btn-link"
                        onClick={() => showInvite(g)}
                        title="Digital invite with this guest's RSVP QR"
                      >
                        <EnvelopeSimple aria-hidden="true" /> Invite
                      </button>
                    )}
                    <button
                      className="rsvp-btn rsvp-btn-edit"
                      onClick={() =>
                        editingId === g.id ? setEditingId(null) : startEdit(g)
                      }
                    >
                      {editingId === g.id ? "Cancel" : "Edit"}
                    </button>
                    <button
                      className="rsvp-btn rsvp-btn-link"
                      aria-expanded={moreId === g.id}
                      aria-label={`More for ${g.name}`}
                      onClick={() => setMoreId(moreId === g.id ? null : g.id)}
                    >
                      {moreId === g.id ? "Less" : "More"}
                    </button>
                    {moreId === g.id && (
                      <div className="rsvp-row-more">
                        <button
                          className="rsvp-btn rsvp-btn-link"
                          onClick={() => copyLink(g)}
                          title="Copy RSVP link"
                        >
                          <LinkSimple aria-hidden="true" /> Link
                        </button>
                        {g.rsvp_token && (
                          <button
                            className="rsvp-btn rsvp-btn-link"
                            onClick={() => showGuestQr(g)}
                            title="Show RSVP QR code"
                          >
                            <QrCode aria-hidden="true" /> QR
                          </button>
                        )}
                        <button
                          className="rsvp-btn rsvp-btn-delete"
                          onClick={() => onDelete(g)}
                          title="Delete guest"
                        >
                          <Trash aria-hidden="true" /> Delete
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {editingId === g.id && (
                  <div className="rsvp-edit-panel">
                    <div className="rsvp-edit-group">
                      <label className="rsvp-edit-label" htmlFor="rsvp-edit-rsvp-status">RSVP Status</label>
                      <select
                        id="rsvp-edit-rsvp-status"
                        className="rsvp-edit-select"
                        value={locks.status ? g.rsvp_status || "pending" : editForm.rsvp_status}
                        disabled={locks.status}
                        onChange={(e) =>
                          setEditForm({ ...editForm, rsvp_status: e.target.value })
                        }
                      >
                        <option value="pending">Pending</option>
                        <option value="confirmed">Confirmed</option>
                        <option value="declined">Declined</option>
                      </select>
                      {locks.status && <span className="rsvp-edit-hint">Set by the event answers below</span>}
                    </div>
                    <div className="rsvp-edit-group">
                      <label className="rsvp-edit-label" htmlFor="rsvp-edit-meal-choice">Meal Choice</label>
                      <select
                        id="rsvp-edit-meal-choice"
                        className="rsvp-edit-select"
                        value={locks.meal ? g.meal_choice || "" : editForm.meal_choice}
                        disabled={locks.meal}
                        onChange={(e) =>
                          setEditForm({ ...editForm, meal_choice: e.target.value })
                        }
                      >
                        {["", ...mealOptions(wedding?.meal_options, g.meal_choice)].map((m) => (
                          <option key={m} value={m}>
                            {m || "Not set"}
                          </option>
                        ))}
                      </select>
                      {locks.meal && <span className="rsvp-edit-hint">Set by the meal event below</span>}
                    </div>
                    <div className="rsvp-edit-group">
                      <label className="rsvp-edit-label" htmlFor="rsvp-edit-email">Email</label>
                      <input
                        id="rsvp-edit-email"
                        className="rsvp-edit-input"
                        type="email"
                        value={editForm.email}
                        onChange={(e) =>
                          setEditForm({ ...editForm, email: e.target.value })
                        }
                        placeholder="guest@example.com"
                      />
                    </div>
                    <div className="rsvp-edit-group">
                      <label className="rsvp-edit-label" htmlFor="rsvp-edit-dietary-notes">Dietary Notes</label>
                      <input
                        id="rsvp-edit-dietary-notes"
                        className="rsvp-edit-input"
                        value={locks.meal ? g.dietary_notes || "" : editForm.dietary_notes}
                        disabled={locks.meal}
                        onChange={(e) =>
                          setEditForm({ ...editForm, dietary_notes: e.target.value })
                        }
                        placeholder="e.g. No pork, Halal…"
                      />
                      {locks.meal && <span className="rsvp-edit-hint">Set by the meal event below</span>}
                    </div>
                    <div className="rsvp-edit-group">
                      <label className="rsvp-edit-label" htmlFor="rsvp-edit-side">Side</label>
                      <select
                        id="rsvp-edit-side"
                        className="rsvp-edit-select"
                        value={editForm.party}
                        onChange={(e) =>
                          setEditForm({ ...editForm, party: e.target.value })
                        }
                      >
                        {PARTY_OPTIONS.map(([v, l]) => (
                          <option key={v} value={v}>{l}</option>
                        ))}
                      </select>
                    </div>
                    <div className="rsvp-edit-group">
                      <label className="rsvp-edit-label" htmlFor="rsvp-edit-relationship">Relationship</label>
                      <select
                        id="rsvp-edit-relationship"
                        className="rsvp-edit-select"
                        value={editForm.relationship_group}
                        onChange={(e) =>
                          setEditForm({ ...editForm, relationship_group: e.target.value, friend_subgroup: "" })
                        }
                      >
                        {RELATIONSHIP_OPTIONS.map(([v, l]) => (
                          <option key={v} value={v}>{l}</option>
                        ))}
                      </select>
                    </div>
                    {editForm.relationship_group === "friends" && (
                      <div className="rsvp-edit-group">
                        <label className="rsvp-edit-label" htmlFor="rsvp-edit-friend-type">Friend Type</label>
                        <select
                          id="rsvp-edit-friend-type"
                          className="rsvp-edit-select"
                          value={editForm.friend_subgroup}
                          onChange={(e) =>
                            setEditForm({ ...editForm, friend_subgroup: e.target.value })
                          }
                        >
                          {FRIEND_SUBGROUP_OPTIONS.map(([v, l]) => (
                            <option key={v} value={v}>{l}</option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div className="rsvp-edit-group">
                      <label className="rsvp-edit-label" htmlFor="rsvp-edit-wants-to-speak">Wants to speak?</label>
                      <select
                        id="rsvp-edit-wants-to-speak"
                        className="rsvp-edit-select"
                        value={editForm.wants_to_speak}
                        onChange={(e) =>
                          setEditForm({ ...editForm, wants_to_speak: e.target.value })
                        }
                      >
                        {SPEECH_OPTIONS.map(([v, l]) => (
                          <option key={v} value={v}>{l}</option>
                        ))}
                      </select>
                    </div>

                    {/* Manual per-event attendance (#78, Phase 6). Writes immediately;
                        the derived RSVP status/meal above follow via the mirror trigger. */}
                    {evRows.length > 0 && (
                      <div className="rsvp-event-edit">
                        <label className="rsvp-edit-label">Per-event attendance</label>
                        <div className="rsvp-edit-hint">Changes here save straight away.</div>
                        {evRows.map(({ ev, status, meal, dietary }) => (
                          <div key={ev.id} className="rsvp-event-edit-row">
                            <span className="rsvp-event-edit-name">
                              {ev.name || "Untitled"}{ev.is_active === false && " (hidden)"}
                            </span>
                            <select
                              className="rsvp-edit-select"
                              aria-label={`${ev.name || "Untitled"} attendance`}
                              value={status}
                              onChange={(e) => {
                                const next = e.target.value;
                                // Clear a stale meal when leaving 'confirmed' so it
                                // doesn't keep feeding the mirror / catering counts.
                                onSetEventResponse(g, ev.id, next === "confirmed" ? { status: next } : { status: next, meal_choice: "" });
                              }}
                            >
                              <option value="pending">Pending</option>
                              <option value="confirmed">Confirmed</option>
                              <option value="declined">Declined</option>
                            </select>
                            {(ev.requires_meal || ev.id === primaryMealEventId) && status === "confirmed" && (
                              <select
                                className="rsvp-edit-select"
                                aria-label={`${ev.name || "Untitled"} meal`}
                                value={meal}
                                onChange={(e) => onSetEventResponse(g, ev.id, { meal_choice: e.target.value })}
                              >
                                {["", ...mealOptions(wedding?.meal_options, meal)].map((m) => (
                                  <option key={m} value={m}>{m || "Not set"}</option>
                                ))}
                              </select>
                            )}
                            {(ev.id === primaryMealEventId || (ev.requires_meal && status === "confirmed")) && (
                              <input
                                className="rsvp-edit-input rsvp-event-edit-diet"
                                aria-label={`${ev.name || "Untitled"} dietary notes`}
                                placeholder="Dietary notes, e.g. No pork, Halal…"
                                maxLength={MAX_NOTES}
                                defaultValue={dietary}
                                onBlur={(e) => {
                                  const next = cleanNotes(e.target.value);
                                  if (next !== dietary) onSetEventResponse(g, ev.id, { dietary_notes: next });
                                }}
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="rsvp-edit-footer">
                      <button
                        className="rsvp-btn rsvp-btn-cancel"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </button>
                      <button
                        className="rsvp-btn rsvp-btn-save"
                        onClick={() => saveEdit(g)}
                        disabled={savingId === g.id}
                      >
                        {savingId === g.id ? "Saving…" : "Save Changes"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
              );
            })
          )}
        </div>
        </>}
      </div>

      {qrTarget && <QrCodeModal {...qrTarget} onClose={() => setQrTarget(null)} />}
      {inviteTarget && (
        <InviteModal
          {...inviteTarget}
          wedding={wedding}
          showToast={showToast}
          onSaveContentTranslations={onSaveContentTranslations}
          onClose={() => setInviteTarget(null)}
        />
      )}
      {showQrSheet && (
        <QrPrintSheet
          guests={guests}
          wedding={wedding}
          origin={window.location.origin}
          onClose={() => setShowQrSheet(false)}
        />
      )}
    </>
  );
}
