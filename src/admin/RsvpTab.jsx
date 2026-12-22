import { useState } from "react";
import DuplicatesPanel from "./DuplicatesPanel.jsx";
import EventTargeting from "./EventTargeting.jsx";
import QrCodeModal from "./QrCodeModal.jsx";
import QrPrintSheet from "./QrPrintSheet.jsx";
import InviteModal from "./InviteModal.jsx";
import { buildInviteSet, inviteKey } from "../lib/eventTargeting.js";
import { aggregateEventStats } from "../lib/eventStats.js";
import { guestNameMatches } from "../lib/guestSearch.js";
import { toggleId, pruneSelection, resolveDeletion, selectedGuests } from "../lib/guestSelection.js";
import { buildRsvpLink } from "../lib/rsvpLink.js";
import { Icon } from "../shared/icons.jsx";

const MEAL_OPTIONS = ["", "Halal", "Vegetarian", "Normal"];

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

const styles = `
  .rsvp-tab { display: flex; flex-direction: column; gap: 20px; }
  .rsvp-stats-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
  .rsvp-stat-card { background: white; border-radius: var(--radius); padding: 20px; box-shadow: var(--shadow); }
  .rsvp-stat-big { font-family: 'Cormorant Garamond', serif; font-size: 36px; font-weight: 400; color: var(--gold); line-height: 1; }
  .rsvp-stat-big.green { color: var(--green); }
  .rsvp-stat-big.red { color: var(--red); }
  .rsvp-stat-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.1em; color: var(--brown); opacity: 0.6; margin-top: 6px; }
  .rsvp-stat-sub { font-size: 12px; color: var(--brown); opacity: 0.7; margin-top: 4px; }
  .rsvp-meal-row { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
  .rsvp-meal-chip { background: var(--warm-white); border: 1px solid rgba(201,168,76,0.2); border-radius: 20px; padding: 2px 9px; font-size: 11px; color: var(--brown); }

  .rsvp-filters { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .rsvp-search-wrap { flex: 1; min-width: 160px; max-width: 280px; position: relative; }
  .rsvp-search-wrap svg { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); width: 14px; color: var(--brown); opacity: 0.5; }
  .rsvp-search-input { width: 100%; padding: 7px 12px 7px 32px; border: 1px solid rgba(201,168,76,0.25); border-radius: 8px; background: white; font-family: 'DM Sans', sans-serif; font-size: 13px; color: var(--charcoal); outline: none; transition: border-color 0.2s; }
  .rsvp-search-input:focus { border-color: var(--gold); }
  .rsvp-search-input::placeholder { color: rgba(92,74,42,0.4); }
  .rsvp-filter-tabs { display: flex; border: 1px solid rgba(201,168,76,0.25); border-radius: 8px; overflow: hidden; }
  .rsvp-filter-tab { padding: 7px 14px; border: none; background: white; cursor: pointer; font-size: 13px; font-weight: 500; color: var(--brown); opacity: 0.7; transition: all 0.15s; font-family: 'DM Sans', sans-serif; }
  .rsvp-filter-tab + .rsvp-filter-tab { border-left: 1px solid rgba(201,168,76,0.25); }
  .rsvp-filter-tab.active { background: var(--gold); color: white; opacity: 1; }
  .rsvp-party-select { padding: 7px 12px; border: 1px solid rgba(201,168,76,0.25); border-radius: 8px; font-family: 'DM Sans', sans-serif; font-size: 13px; color: var(--brown); background: white; cursor: pointer; }
  .rsvp-filter-count { margin-left: auto; font-size: 13px; color: var(--brown); opacity: 0.5; }

  .rsvp-list { display: flex; flex-direction: column; gap: 6px; }
  .rsvp-row { background: white; border-radius: var(--radius); box-shadow: var(--shadow); overflow: hidden; border: 1.5px solid transparent; transition: border-color 0.15s; }
  .rsvp-row:hover { border-color: rgba(201,168,76,0.25); }
  .rsvp-row-main { display: flex; align-items: center; gap: 12px; padding: 14px 18px; }
  .rsvp-name-col { flex: 1; min-width: 0; }
  .rsvp-guest-name { font-size: 14px; font-weight: 500; color: var(--charcoal); }
  .rsvp-guest-meta { font-size: 11px; color: var(--brown); opacity: 0.6; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .rsvp-status-badge { padding: 3px 10px; border-radius: 20px; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; flex-shrink: 0; }
  .rsvp-status-confirmed { background: #edf7f2; color: #2d6a4f; border: 1px solid rgba(45,106,79,0.3); }
  .rsvp-status-declined { background: #fdf0ee; color: #c0392b; border: 1px solid rgba(192,57,43,0.3); }
  .rsvp-status-pending { background: var(--warm-white); color: var(--gold-dark); border: 1px solid rgba(201,168,76,0.3); }
  .rsvp-meal-col { font-size: 12px; color: var(--brown); opacity: 0.75; flex-shrink: 0; min-width: 90px; }
  .rsvp-row-actions { display: flex; gap: 6px; flex-shrink: 0; }
  .rsvp-btn { padding: 5px 12px; border-radius: 6px; font-size: 12px; font-weight: 500; cursor: pointer; border: 1px solid; transition: all 0.15s; font-family: 'DM Sans', sans-serif; white-space: nowrap; }
  .rsvp-btn-edit { border-color: rgba(201,168,76,0.3); background: var(--warm-white); color: var(--brown); }
  .rsvp-btn-edit:hover { border-color: var(--gold); color: var(--gold-dark); }
  .rsvp-btn-link { border-color: rgba(92,74,42,0.15); background: white; color: var(--brown); opacity: 0.65; }
  .rsvp-btn-link:hover { opacity: 1; border-color: var(--gold); }
  .rsvp-btn-save { border-color: var(--green); background: var(--green); color: white; }
  .rsvp-btn-save:hover { background: #1e4d38; }
  .rsvp-btn-cancel { border-color: rgba(92,74,42,0.2); background: white; color: var(--brown); }
  .rsvp-btn-delete { border-color: rgba(192,57,43,0.25); background: white; color: #c0392b; opacity: 0.7; margin-left: 8px; }
  .rsvp-btn-delete:hover { opacity: 1; border-color: #c0392b; background: rgba(192,57,43,0.05); }

  .rsvp-edit-panel { border-top: 1px solid rgba(201,168,76,0.15); padding: 14px 18px; background: var(--warm-white); display: grid; grid-template-columns: 1fr 1fr; gap: 12px; animation: fadeIn 0.15s ease; }
  .rsvp-edit-group { display: flex; flex-direction: column; gap: 4px; }
  .rsvp-edit-group.full { grid-column: 1 / -1; }
  .rsvp-edit-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--brown); opacity: 0.6; font-weight: 600; }
  .rsvp-edit-select, .rsvp-edit-input { padding: 8px 10px; border: 1px solid rgba(201,168,76,0.3); border-radius: 6px; font-family: 'DM Sans', sans-serif; font-size: 13px; color: var(--charcoal); background: white; }
  .rsvp-edit-select:focus, .rsvp-edit-input:focus { outline: none; border-color: var(--gold); }
  .rsvp-edit-footer { grid-column: 1 / -1; display: flex; gap: 8px; justify-content: flex-end; }

  .rsvp-empty { text-align: center; padding: 48px; color: var(--brown); opacity: 0.45; font-size: 14px; }

  /* Multi-select delete (#178) */
  .rsvp-select-box { width: 16px; height: 16px; accent-color: var(--gold); cursor: pointer; flex-shrink: 0; margin: 0; }
  .rsvp-selectall { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--brown); opacity: 0.75; cursor: pointer; user-select: none; }
  .rsvp-bulkbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; background: #fdf0ee; border: 1px solid rgba(192,57,43,0.25); border-radius: var(--radius); padding: 10px 16px; }
  .rsvp-bulkbar-count { font-size: 13px; font-weight: 600; color: #c0392b; margin-right: auto; }
  .rsvp-bulkbar-delete { border-color: #c0392b; background: #c0392b; color: white; }
  .rsvp-bulkbar-delete:hover { background: #a33227; }
  .rsvp-row.selected { border-color: rgba(192,57,43,0.4); background: #fffbfa; }

  /* Per-event stats + warnings (#78, Phase 6) */
  .rsvp-warn-banner { background: #fff8e6; border: 1px solid rgba(201,168,76,0.4); border-radius: 10px; padding: 12px 16px; font-size: 13px; color: var(--gold-dark); }
  .rsvp-section-label { font-size: 12px; text-transform: uppercase; letter-spacing: 0.1em; color: var(--brown); opacity: 0.7; font-weight: 600; margin-bottom: 8px; }
  .rsvp-evstats { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 12px; }
  .rsvp-evstat-card { background: white; border-radius: var(--radius); padding: 16px; box-shadow: var(--shadow); }
  .rsvp-evstat-name { font-size: 14px; font-weight: 600; color: var(--charcoal); }
  .rsvp-evstat-time { font-size: 11px; color: var(--brown); opacity: 0.6; font-weight: 400; margin-left: 6px; }
  .rsvp-evstat-nums { display: flex; gap: 14px; margin-top: 10px; }
  .rsvp-evstat-num { font-family: 'Cormorant Garamond', serif; font-size: 26px; line-height: 1; }
  .rsvp-evstat-num.green { color: var(--green); }
  .rsvp-evstat-num.red { color: var(--red); }
  .rsvp-evstat-num.gold { color: var(--gold); }
  .rsvp-evstat-numlabel { font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--brown); opacity: 0.6; margin-top: 3px; }
  .rsvp-evstat-meals { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 10px; }

  /* Manual per-event attendance editor inside the edit panel */
  .rsvp-event-edit { grid-column: 1 / -1; border-top: 1px dashed rgba(201,168,76,0.3); padding-top: 10px; }
  .rsvp-event-edit-row { display: flex; align-items: center; gap: 8px; padding: 5px 0; flex-wrap: wrap; }
  .rsvp-event-edit-name { flex: 1; min-width: 110px; font-size: 13px; color: var(--charcoal); }

  @media (max-width: 640px) {
    .rsvp-stats-grid { grid-template-columns: repeat(2, 1fr); }
    .rsvp-meal-col { display: none; }
    .rsvp-edit-panel { grid-template-columns: 1fr; }
    /* Stack actions below name+badge so the name gets full width */
    .rsvp-row-main { flex-wrap: wrap; padding: 10px 14px; gap: 8px; }
    .rsvp-name-col { flex: 1 1 auto; min-width: 0; }
    .rsvp-row-actions {
      flex: 0 0 100%;
      justify-content: flex-end;
      padding-top: 8px;
      border-top: 1px solid rgba(201,168,76,0.08);
    }
  }
`;

export default function RsvpTab({
  guests, wedding = null, onUpdate, onDelete, onBulkDelete, showToast,
  enableSmartRsvp = false, events = [], eventRsvps = [], primaryMealEventId = null,
  onSetInvited, onBulkInvite, onSetEventResponse,
  duplicates = [], onMergeGuests, onDismissDuplicate,
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [partyFilter, setPartyFilter] = useState("all");
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [savingId, setSavingId] = useState(null);
  const [qrTarget, setQrTarget] = useState(null); // { url, title, filename }
  const [showQrSheet, setShowQrSheet] = useState(false);
  const [inviteTarget, setInviteTarget] = useState(null); // { guest, filename }; guest null = general
  const [rawSelected, setRawSelected] = useState(() => new Set()); // guest ids ticked for deletion

  // Plus-ones (#38) are their own child guest rows. Responder stats count only
  // primaries (the invitations); headcount counts every confirmed body.
  const primaries = guests.filter((g) => !g.primary_guest_id);

  // Per-guest event targeting (#78, Phase 4). Only primaries are targeted;
  // plus-ones inherit their primary's invited events at submit time.
  const activeEvents = (events || []).filter((e) => e.is_active !== false);
  const inviteSet = buildInviteSet(eventRsvps);
  const showTargeting = enableSmartRsvp && activeEvents.length > 0 && onSetInvited && onBulkInvite;

  // Per-event stats + the meal-event misconfiguration warning (#78, Phase 6).
  const showEventStats = enableSmartRsvp && activeEvents.length > 0;
  const eventStats = showEventStats ? aggregateEventStats(activeEvents, eventRsvps) : [];
  const mealEventMissing = enableSmartRsvp
    && activeEvents.some((e) => e.requires_meal)
    && !primaryMealEventId;
  const confirmed = primaries.filter((g) => g.rsvp_status === "confirmed");
  const declined = primaries.filter((g) => g.rsvp_status === "declined");
  const pending = primaries.filter((g) => g.rsvp_status === "pending");
  const headcount = guests.filter((g) => g.rsvp_status === "confirmed").length;

  // Look-ups for labelling child rows and showing a primary's party size.
  const nameById = Object.fromEntries(guests.map((g) => [g.id, g.name]));
  const childCount = guests.reduce((acc, g) => {
    if (g.primary_guest_id) acc[g.primary_guest_id] = (acc[g.primary_guest_id] || 0) + 1;
    return acc;
  }, {});

  const mealCounts = confirmed.reduce((acc, g) => {
    const m = g.meal_choice?.trim() || "Not set";
    acc[m] = (acc[m] || 0) + 1;
    return acc;
  }, {});

  // The editing guest's invited events + their current per-event answer (Phase 6).
  // Plus-ones inherit their primary's invited set, so resolve eligibility against
  // the owning primary (a plus-one may not have its own row for a later-added event).
  const guestEventRows = (g) => {
    const ownerId = g.primary_guest_id || g.id;
    return activeEvents
      .filter((ev) => inviteSet.has(inviteKey(ownerId, ev.id)))
      .map((ev) => {
        const row = eventRsvps.find((r) => r.guest_id === g.id && r.event_id === ev.id);
        return { ev, status: row?.status || "pending", meal: row?.meal_choice || "" };
      });
  };

  const filtered = guests
    .filter((g) => guestNameMatches(g, search))
    .filter((g) => statusFilter === "all" || g.rsvp_status === statusFilter)
    .filter((g) => partyFilter === "all" || (g.party || "") === partyFilter)
    .sort((a, b) => a.name.localeCompare(b.name));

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
    const patch = {
      rsvp_status: editForm.rsvp_status,
      meal_choice: editForm.meal_choice,
      dietary_notes: editForm.dietary_notes,
      relationship_group: editForm.relationship_group,
      friend_subgroup: editForm.relationship_group === "friends" ? editForm.friend_subgroup : "",
      party: editForm.party,
      email: editForm.email.trim(),
      wants_to_speak: editForm.wants_to_speak,
    };
    if (editForm.rsvp_status !== (g.rsvp_status || "pending")) {
      patch.rsvp_at = new Date().toISOString();
    }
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
      <style>{styles}</style>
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

        {/* Per-guest event targeting (#78) */}
        {showTargeting && (
          <EventTargeting
            primaries={primaries}
            events={activeEvents}
            inviteSet={inviteSet}
            onSetInvited={onSetInvited}
            onBulkInvite={onBulkInvite}
          />
        )}

        {/* Meal-event misconfiguration warning (#78, Phase 6) */}
        {mealEventMissing && (
          <div className="rsvp-warn-banner">
            ⚠️ Smart RSVP is on and an event collects a meal, but no “meal choice comes from”
            event is designated in Wedding Setup — guest meal choices won’t feed seating &amp; catering
            until you pick one.
          </div>
        )}

        {/* Per-event stats (#78, Phase 6) */}
        {showEventStats && (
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
                    {ev?.requires_meal && Object.keys(s.mealCounts).length > 0 && (
                      <div className="rsvp-evstat-meals">
                        {Object.entries(s.mealCounts).map(([m, c]) => (
                          <span key={m} className="rsvp-meal-chip">{m}: {c}</span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Stats */}
        <div className="rsvp-stats-grid">
          <div className="rsvp-stat-card">
            <div className="rsvp-stat-big">{primaries.length}</div>
            <div className="rsvp-stat-label">Total Invited</div>
          </div>
          <div className="rsvp-stat-card">
            <div className="rsvp-stat-big green">{confirmed.length}</div>
            <div className="rsvp-stat-label">Confirmed</div>
            <div className="rsvp-stat-sub">Headcount: {headcount}</div>
            {Object.keys(mealCounts).length > 0 && (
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
          <div className="rsvp-filter-tabs">
            {[
              ["all", "All"],
              ["confirmed", "Confirmed"],
              ["declined", "Declined"],
              ["pending", "Pending"],
            ].map(([k, l]) => (
              <button
                key={k}
                className={`rsvp-filter-tab ${statusFilter === k ? "active" : ""}`}
                onClick={() => setStatusFilter(k)}
              >
                {l}
              </button>
            ))}
          </div>
          <select
            className="rsvp-party-select"
            value={partyFilter}
            onChange={(e) => setPartyFilter(e.target.value)}
          >
            <option value="all">All guests</option>
            <option value="bride">Bride side</option>
            <option value="groom">Groom side</option>
          </select>
          <button
            className="rsvp-btn rsvp-btn-link"
            onClick={showGenericQr}
            title="QR code for the generic RSVP link"
          >
            ▦ RSVP QR
          </button>
          <button
            className="rsvp-btn rsvp-btn-link"
            onClick={() => showInvite(null)}
            title="Digital invite for anyone, with your wedding site QR"
          >
            💌 General invite
          </button>
          {anyTokens && (
            <button
              className="rsvp-btn rsvp-btn-link"
              onClick={() => setShowQrSheet(true)}
              title="Printable sheet of every guest's personalized RSVP QR"
            >
              🖨️ Print QR sheet
            </button>
          )}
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
            the parent can act on it. Same idiom as showTargeting above: gate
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
              🗑 Delete selected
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
            filtered.map((g) => (
              <div key={g.id} className={selected.has(g.id) ? "rsvp-row selected" : "rsvp-row"}>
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
                            g.relationship_group
                              ? (g.relationship_group === "friends" && g.friend_subgroup
                                  ? `friend (${g.friend_subgroup.replace(/_/g, " ")})`
                                  : g.relationship_group)
                              : null,
                            childCount[g.id] ? `+${childCount[g.id]} guest${childCount[g.id] > 1 ? "s" : ""}` : null,
                            g.wants_to_speak === "yes" ? "🎤 speech" : null,
                            g.dietary_notes?.trim() || null,
                            g.email?.trim() || null,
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
                  <span className="rsvp-meal-col">
                    {g.meal_choice?.trim() ||
                      (g.rsvp_status === "confirmed" ? "No meal set" : "—")}
                  </span>
                  <div className="rsvp-row-actions">
                    <button
                      className="rsvp-btn rsvp-btn-link"
                      onClick={() => copyLink(g)}
                      title="Copy RSVP link"
                    >
                      🔗 Link
                    </button>
                    {g.rsvp_token && (
                      <button
                        className="rsvp-btn rsvp-btn-link"
                        onClick={() => showGuestQr(g)}
                        title="Show RSVP QR code"
                      >
                        ▦ QR
                      </button>
                    )}
                    {!g.primary_guest_id && g.rsvp_token && (
                      <button
                        className="rsvp-btn rsvp-btn-link"
                        onClick={() => showInvite(g)}
                        title="Digital invite with this guest's RSVP QR"
                      >
                        💌 Invite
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
                      className="rsvp-btn rsvp-btn-delete"
                      onClick={() => onDelete(g)}
                      title="Delete guest"
                    >
                      🗑 Delete
                    </button>
                  </div>
                </div>

                {editingId === g.id && (
                  <div className="rsvp-edit-panel">
                    <div className="rsvp-edit-group">
                      <label className="rsvp-edit-label">RSVP Status</label>
                      <select
                        className="rsvp-edit-select"
                        value={editForm.rsvp_status}
                        onChange={(e) =>
                          setEditForm({ ...editForm, rsvp_status: e.target.value })
                        }
                      >
                        <option value="pending">Pending</option>
                        <option value="confirmed">Confirmed</option>
                        <option value="declined">Declined</option>
                      </select>
                    </div>
                    <div className="rsvp-edit-group">
                      <label className="rsvp-edit-label">Meal Choice</label>
                      <select
                        className="rsvp-edit-select"
                        value={editForm.meal_choice}
                        onChange={(e) =>
                          setEditForm({ ...editForm, meal_choice: e.target.value })
                        }
                      >
                        {MEAL_OPTIONS.map((m) => (
                          <option key={m} value={m}>
                            {m || "Not set"}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="rsvp-edit-group">
                      <label className="rsvp-edit-label">Email</label>
                      <input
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
                      <label className="rsvp-edit-label">Dietary Notes</label>
                      <input
                        className="rsvp-edit-input"
                        value={editForm.dietary_notes}
                        onChange={(e) =>
                          setEditForm({ ...editForm, dietary_notes: e.target.value })
                        }
                        placeholder="e.g. No pork, Halal…"
                      />
                    </div>
                    <div className="rsvp-edit-group">
                      <label className="rsvp-edit-label">Side</label>
                      <select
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
                      <label className="rsvp-edit-label">Relationship</label>
                      <select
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
                        <label className="rsvp-edit-label">Friend Type</label>
                        <select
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
                      <label className="rsvp-edit-label">Wants to speak?</label>
                      <select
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
                    {enableSmartRsvp && onSetEventResponse && guestEventRows(g).length > 0 && (
                      <div className="rsvp-event-edit">
                        <label className="rsvp-edit-label">Per-event attendance</label>
                        {guestEventRows(g).map(({ ev, status, meal }) => (
                          <div key={ev.id} className="rsvp-event-edit-row">
                            <span className="rsvp-event-edit-name">{ev.name || "Untitled"}</span>
                            <select
                              className="rsvp-edit-select"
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
                            {ev.requires_meal && status === "confirmed" && (
                              <select
                                className="rsvp-edit-select"
                                value={meal}
                                onChange={(e) => onSetEventResponse(g, ev.id, { meal_choice: e.target.value })}
                              >
                                {MEAL_OPTIONS.map((m) => (
                                  <option key={m} value={m}>{m || "Not set"}</option>
                                ))}
                              </select>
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
            ))
          )}
        </div>
      </div>

      {qrTarget && <QrCodeModal {...qrTarget} onClose={() => setQrTarget(null)} />}
      {inviteTarget && (
        <InviteModal
          {...inviteTarget}
          wedding={wedding}
          showToast={showToast}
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
