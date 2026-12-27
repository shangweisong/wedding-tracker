import { useState, useEffect, useCallback, useRef, lazy, Suspense } from "react";
import { Link } from "react-router-dom";
import { sb, isDemoMode, supabase, COUPLE_EMAIL, HELPER_EMAIL, getRole } from "../lib/supabase.js";
import { applyCheckin } from "../lib/checkin.js";
import { nextFreeDraw } from "../lib/draw.js";
import { shouldPromptAngbao, applyAngbaoReceived } from "../lib/angbao.js";
import { guestFetchPlan } from "../lib/guestSource.js";
import { weddingFloorplansPlan } from "../lib/weddingSource.js";
import { cleanName, cleanNotes, cleanTable, cleanParty, cleanAmount } from "../lib/validation.js";
import { parseCSV, dedupeGuestImports, toCSV, guestImportTemplateCSV } from "../lib/csv.js";
import { formatTime } from "../lib/format.js";
import { coupleName, cleanNameOrder } from "../lib/coupleName.js";
import { guestMatchesSearch } from "../lib/guestSearch.js";
import { resolveDeletion } from "../lib/guestSelection.js";
import { diffEvents } from "../lib/eventDiff.js";
import { applyRsvpMirror, eventAnswers, eventAnswerWrite } from "../lib/eventEdit.js";
import { needsSentUpdate } from "../lib/invitationLog.js";
import { mergePolledGuests } from "../lib/polling.js";
import { Icon } from "../shared/icons.jsx";
import { normalizeFloorplans } from "../lib/floorplan.js";
import "./AdminApp.css";

// Lazy-load admin tabs & panels (#114) so initial login and D-Day helper views
// don't download Planning-only tabs (@dnd-kit, SeatingTab, BudgetTab, etc.).
const RsvpTab = lazy(() => import("./RsvpTab.jsx"));
const SeatingTab = lazy(() => import("./SeatingTab.jsx"));
const WeddingSetupTab = lazy(() => import("./WeddingSetupTab.jsx"));
const WeddingPageTab = lazy(() => import("../wedding/WeddingPageTab.jsx"));
const WishesWrappedTab = lazy(() => import("./WishesWrappedTab.jsx"));
const BudgetTab = lazy(() => import("./BudgetTab.jsx"));
const RunsheetTab = lazy(() => import("./RunsheetTab.jsx"));
const ChecklistTab = lazy(() => import("./ChecklistTab.jsx"));
const PhotowallTab = lazy(() => import("./PhotowallTab.jsx"));
const PhotowallSlideshowTab = lazy(() => import("./PhotowallSlideshowTab.jsx"));
const FloorplanPanel = lazy(() => import("./FloorplanPanel.jsx"));

const TAB_FALLBACK = (
  <div className="empty">
    <div className="empty-text">Loading…</div>
  </div>
);

// ─── ANGBAO FEATURE TOGGLE ────────────────────────────────────────────────────
// Set VITE_ENABLE_ANGBAO=false to hide all ang-bao tracking UI (stat pill,
// Angbao Tracker tab, per-guest toggles, Submissions tab, public gift page) for
// events where collecting ang-bao isn't applicable. Existing angbao data in the
// DB is preserved and reappears if the feature is re-enabled. Default = enabled.
const ANGBAO_ENABLED = import.meta.env.VITE_ENABLE_ANGBAO !== "false";
// Same build-time flag the public page honors (#138); the D-Day slideshow tab
// additionally needs the couple to have enabled the photowall in Wedding Setup.
const PHOTOWALL_ENABLED = import.meta.env.VITE_ENABLE_PHOTOWALL !== "false";

// ─── DEMO MODE (no Supabase) ──────────────────────────────────────────────────
const DEMO_GUESTS = [
  { id: 1, name: "Tan Wei Ming", party: "bride", table_number: "1", table_id: "t1", checked_in: true, checked_in_at: "2024-06-15T18:32:00", angbao_given: true, angbao_amount: 200, draw_number: 1, notes: "Best man", is_vip: true, rsvp_status: "confirmed", rsvp_at: "2024-05-01T10:00:00", meal_choice: "Chicken", plus_one_name: "Emily Tan", dietary_notes: "", rsvp_message: "Can't wait!", rsvp_token: "a1b2c3d4-e5f6-7890-abcd-ef1234567890", email: "wei.ming@example.com" },
  { id: 2, name: "Lim Siew Yong", party: "groom", table_number: "1", table_id: "t1", checked_in: true, checked_in_at: "2024-06-15T18:45:00", angbao_given: true, angbao_amount: 150, draw_number: 2, notes: "", is_vip: false, rsvp_status: "confirmed", rsvp_at: "2024-05-03T14:20:00", meal_choice: "Fish", plus_one_name: "", dietary_notes: "No shellfish", rsvp_message: "Wishing you both a lifetime of joy, laughter, and endless adventures together! 🥂", rsvp_token: "b2c3d4e5-f6a7-8901-bcde-f01234567891", email: "siew.yong@example.com" },
  { id: 3, name: "Ahmad Razif", party: "groom", table_number: "2", table_id: null, checked_in: false, checked_in_at: null, angbao_given: false, angbao_amount: 0, draw_number: null, notes: "Vegetarian", is_vip: false, rsvp_status: "pending", rsvp_at: null, meal_choice: "", plus_one_name: "", dietary_notes: "", rsvp_message: "So happy to celebrate this beautiful day with you. May your love grow stronger each year! ❤️", rsvp_token: "c3d4e5f6-a7b8-9012-cdef-012345678902", email: "" },
  { id: 4, name: "Priya Nair", party: "bride", table_number: "2", table_id: null, checked_in: true, checked_in_at: "2024-06-15T19:01:00", angbao_given: true, angbao_amount: 100, draw_number: 3, notes: "", is_vip: false, rsvp_status: "confirmed", rsvp_at: "2024-04-28T09:15:00", meal_choice: "Vegetarian", plus_one_name: "Raj Nair", dietary_notes: "Vegetarian only", rsvp_message: "Congratulations!", rsvp_token: "d4e5f6a7-b8c9-0123-defa-123456789013", email: "priya.nair@example.com" },
  { id: 5, name: "Chen Jing Wen", party: "bride", table_number: "3", table_id: null, checked_in: false, checked_in_at: null, angbao_given: false, angbao_amount: 0, draw_number: null, notes: "", is_vip: false, rsvp_status: "declined", rsvp_at: "2024-05-10T16:00:00", meal_choice: "", plus_one_name: "", dietary_notes: "", rsvp_message: "Sorry, will be overseas that week!", rsvp_token: "e5f6a7b8-c9d0-1234-efab-234567890124", email: "jing.wen@example.com" },
  { id: 6, name: "Ng Boon Kiat", party: "groom", table_number: "3", table_id: null, checked_in: true, checked_in_at: "2024-06-15T19:15:00", angbao_given: false, angbao_amount: 0, draw_number: null, notes: "Uncle of groom", is_vip: true, rsvp_status: "confirmed", rsvp_at: "2024-04-20T11:30:00", meal_choice: "Chicken", plus_one_name: "", dietary_notes: "", rsvp_message: "Congratulations!! May your marriage be as beautiful and wonderful as this glorious day! 🎉🎊", rsvp_token: "f6a7b8c9-d0e1-2345-fabc-345678901235", email: "boon.kiat@example.com" },
  { id: 7, name: "Siti Rahimah", party: "groom", table_number: "4", table_id: null, checked_in: false, checked_in_at: null, angbao_given: false, angbao_amount: 0, draw_number: null, notes: "", is_vip: false, rsvp_status: "pending", rsvp_at: null, meal_choice: "", plus_one_name: "", dietary_notes: "Halal only", rsvp_message: "The most wonderful couple I know! Wishing you all the happiness, love, and joy forever!! ❤️❤️❤️", rsvp_token: "07a8b9c0-e1f2-3456-abcd-456789012346", email: "" },
  { id: 8, name: "David Koh", party: "groom", table_number: "4", table_id: "t2", checked_in: true, checked_in_at: "2024-06-15T18:50:00", angbao_given: true, angbao_amount: 300, draw_number: 4, notes: "Boss", is_vip: true, rsvp_status: "confirmed", rsvp_at: "2024-04-15T08:00:00", meal_choice: "Fish", plus_one_name: "Karen Koh", dietary_notes: "", rsvp_message: "Looking forward to it!", rsvp_token: "18b9c0d1-f2a3-4567-bcde-567890123457", email: "david.koh@example.com" },
];

const DEMO_WEDDING = {
  bride_name: "Siew Yong",
  groom_name: "Wei Ming",
  name_order: "bride_first",
  wedding_date: "2026-12-12",
  venue_name: "The Grand Ballroom",
  venue_address: "123 Wedding Ave, Singapore",
  ceremony_time: "14:00",
  dinner_time: "18:30",
  tea_ceremony_time: "",
  slug: "wei-ming-and-siew-yong",
  is_published: true,
  floorplans: [],
};

// ─── MAIN APP ─────────────────────────────────────────────────────────────────
export default function WeddingTracker() {
  const [unlocked, setUnlocked] = useState(isDemoMode);
  const [role, setRole] = useState(isDemoMode ? "couple" : null); // 'couple' | 'helper'
  const [selectedRole, setSelectedRole] = useState(null); // chosen on login screen before auth
  const [accessCode, setAccessCode] = useState("");
  const [pinError, setPinError] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [pinFailCount, setPinFailCount] = useState(0);
  const [pinLocked, setPinLocked] = useState(false);
  const [guests, setGuests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [guestLoadError, setGuestLoadError] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [mode, setMode] = useState("planning"); // "planning" | "dday"
  const [view, setView] = useState("rsvp");
  const [modal, setModal] = useState(null); // 'add' | 'edit' | 'upload' | 'setup'
  const [editGuest, setEditGuest] = useState(null);
  const [formNameError, setFormNameError] = useState("");
  const [toast, setToast] = useState(null);
  const [form, setForm] = useState({ name: "", table_number: "", notes: "", party: "", is_vip: false });
  const [csvText, setCsvText] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [activePopup, setActivePopup] = useState(null); // guest id
  const [angbaoPrompt, setAngbaoPrompt] = useState(null); // guest to ask "🧧 received?" for after check-in (#151)
  // Helper-side wishes data (#149): the helper's guest rows carry no
  // rsvp_message, so the D-Day Wishes tab lazily fetches the read-only
  // get_wishes_guests projection on first open. null = not fetched yet.
  const [wishesGuests, setWishesGuests] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [approveSub, setApproveSub] = useState(null); // submission being reviewed
  const [approveSearch, setApproveSearch] = useState("");
  const [approveAmount, setApproveAmount] = useState("");
  const [wedding, setWedding] = useState(undefined); // undefined = not fetched, null = no row yet, object = configured
  const [weddingEvents, setWeddingEvents] = useState([]); // smart-RSVP event list (#78)
  const [eventRsvps, setEventRsvps] = useState([]); // guests' saved per-event answers (#78)
  const [duplicates, setDuplicates] = useState([]); // near-duplicate guest pairs awaiting review
  const [setupOpen, setSetupOpen] = useState(false);
  // Always an array — one entry for a single-row delete, many for the RSVP
  // tab's multi-select (#178). One modal serves both.
  const [pendingDeletes, setPendingDeletes] = useState([]);
  const [onDeleteConfirmed, setOnDeleteConfirmed] = useState(null); // caller cleanup (clear selection)
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [safeDeleteEnabled, setSafeDeleteEnabled] = useState(
    () => localStorage.getItem("safeDelete") !== "false"
  );

  // Guests with an in-flight write (or a focused amount input) must not be
  // overwritten by the 5-second poll, or a helper's keystrokes get clobbered.
  const pendingIds = useRef(new Set());
  const editingId = useRef(null);
  // Debounce timers for angbao-amount persistence, keyed by guest id.
  const amountTimers = useRef({});

  // Restore an existing session on load (Supabase persists it in localStorage).
  useEffect(() => {
    if (isDemoMode) return;
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) return;
      const r = getRole(data.session.user.email);
      if (!r) { supabase.auth.signOut(); return; } // unrecognised account — fail closed
      // No JWT app_role claim to sync: public.is_helper() enforces the split at the
      // DB layer from the signed-in email (auth.email()) directly.
      setRole(r);
      // Helpers land on the D-Day guest list, not the couple's planning view
      // (the initial `view` state is "rsvp", which has no tab in D-Day mode).
      if (r === "helper") { setMode("dday"); setView("guests"); }
      setUnlocked(true);
    });
  }, []);

  const unlock = async (e) => {
    e?.preventDefault?.();
    if (isDemoMode) { setUnlocked(true); return; }
    if (!accessCode || unlocking || !selectedRole || pinLocked) return;
    setUnlocking(true);
    setPinError("");
    // The access code is verified server-side by Supabase Auth — it is never
    // compared in the browser and never shipped in the bundle.
    const email = selectedRole === "couple" ? COUPLE_EMAIL : HELPER_EMAIL;
    const { error } = await supabase.auth.signInWithPassword({ email, password: accessCode });
    setUnlocking(false);
    if (error) {
      // Only genuine wrong-code rejections should burn toward the lockout.
      // Transient failures (network blips, outages) must not lock out a helper
      // who typed the correct code; server rate-limits pause without counting.
      const msg = error.message?.toLowerCase() || "";
      const isRateLimited =
        error.status === 429 || msg.includes("too many") || msg.includes("rate");
      const isInvalidCredential =
        error.code === "invalid_credentials" ||
        msg.includes("invalid login credentials") ||
        msg.includes("invalid credentials");
      if (isRateLimited) {
        // Throttled by the server — cool down but don't count it as a bad code.
        setPinError("Too many attempts — wait 60 seconds before trying again");
        setPinLocked(true);
        setTimeout(() => { setPinLocked(false); setPinFailCount(0); setPinError(""); }, 60_000);
        setAccessCode("");
      } else if (isInvalidCredential) {
        const newCount = pinFailCount + 1;
        setPinFailCount(newCount);
        if (newCount >= 3) {
          setPinError("Too many attempts — wait 60 seconds before trying again");
          setPinLocked(true);
          setTimeout(() => { setPinLocked(false); setPinFailCount(0); setPinError(""); }, 60_000);
        } else {
          setPinError("Incorrect access code, try again");
        }
        setAccessCode("");
      } else {
        // Transient/network error — let them retry without penalty or retyping.
        setPinError("Something went wrong — please try again");
      }
    } else {
      // Role is enforced at the DB layer by public.is_helper(), which reads the
      // signed-in email (auth.email()) directly — no JWT app_role claim to sync.
      setRole(selectedRole);
      // Same D-Day landing as the session-restore path above.
      if (selectedRole === "helper") { setMode("dday"); setView("guests"); }
      setUnlocked(true);
    }
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    try { localStorage.removeItem("wishesWrappedSession"); } catch { /* ignore */ }
    setUnlocked(false);
    setRole(null);
    setSelectedRole(null);
    setMode("planning");
    setView("rsvp"); // matches the initial state so the next login starts clean
    setGuests([]);
    setWishesGuests(null);
    setSubmissions([]);
    setEventRsvps([]);
    setDuplicates([]);
    setAccessCode("");
    setPinError("");
    setPinFailCount(0);
    setPinLocked(false);
  };

  const toastTimer = useRef(null);
  // Pass an onUndo callback to render an "Undo" button; undoable toasts linger
  // a little longer so there is time to react.
  const showToast = (message, onUndo = null) => {
    clearTimeout(toastTimer.current);
    setToast({ message, onUndo });
    toastTimer.current = setTimeout(() => setToast(null), onUndo ? 5000 : 2500);
  };

  // Load guests
  // Close popup when clicking outside
  useEffect(() => {
    const handler = (e) => { if (!e.target.closest(".table-guest-row")) setActivePopup(null); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const loadGuests = useCallback(async () => {
    if (isDemoMode) {
      setGuests(DEMO_GUESTS);
      setLoading(false);
      return;
    }
    try {
      // Helpers read the get_checkin_guests projection — since #99 they have no
      // direct select on guests, so couple-only columns (notes, angbao_*,
      // rsvp_token, contact details) never reach their browser. A not-yet-known
      // role takes the direct select; RLS is the real gate either way.
      const plan = guestFetchPlan(role);
      const data = plan.kind === "rpc" ? await sb.rpc(plan.fn, {}) : await sb.select(plan.table);
      if (Array.isArray(data)) {
        // Merge, don't replace: keep the local copy of any row that has a write
        // in flight or whose amount field is focused, and bail out when nothing
        // changed so idle 5-second polls don't re-render the whole admin app.
        setGuests((prev) =>
          mergePolledGuests(prev, data, pendingIds.current, editingId.current)
        );
        setGuestLoadError(false);
      }
    } catch {
      setGuestLoadError(true);
      showToast("Failed to load guests");
    }
    setLoading(false);
    // A role flip re-creates this callback, which re-runs the effect below —
    // a helper sign-in immediately refetches via the projection and rebinds
    // the poll to it.
  }, [role]);

  useEffect(() => {
    if (!unlocked) return;
    // Initial fetch after sign-in, then poll while visible.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadGuests();
    const unsub = sb.subscribeToChanges("guests", loadGuests);
    return unsub;
  }, [unlocked, loadGuests]);

  // Guards against a stale role-specific load overwriting a newer one: loadWedding
  // is re-created on `role` / `unlocked`, so two requests can be in flight
  // together — only the latest may commit.
  const weddingLoadGeneration = useRef(0);

  const loadWedding = useCallback(async () => {
    const generation = ++weddingLoadGeneration.current;
    if (isDemoMode) {
      setWedding(DEMO_WEDDING);
      return;
    }
    try {
      const fetchFloorplans = async () => {
        const plan = weddingFloorplansPlan(role);
        let raw;
        if (plan.kind === "rpc") {
          const rows = await sb.rpc(plan.fn, {});
          raw = Array.isArray(rows) && rows.length ? rows[0].floorplans : null;
        } else {
          const { data: frows, error: ferr } = await supabase
            .from(plan.table).select(plan.column).limit(1);
          if (ferr) throw ferr;
          raw = frows?.[0]?.floorplans;
        }
        return normalizeFloorplans(raw);
      };

      // Parallelize independent wedding config RPCs so admin load takes 1 RTT
      // instead of 6 sequential round trips. Couple-only RPCs are skipped for
      // helpers (they would return 0 rows anyway).
      const isHelper = role === "helper";
      const [baseRes, budgetRes, checklistRes, openRsvpRes, photowallRes, floorplansRes] =
        await Promise.allSettled([
          sb.rpc("get_wedding_config", {}),
          isHelper ? Promise.resolve(null) : sb.rpc("get_budget_config", {}),
          isHelper ? Promise.resolve(null) : sb.rpc("get_checklist_config", {}),
          isHelper ? Promise.resolve(null) : sb.rpc("get_open_rsvp_admin_config", {}),
          isHelper ? Promise.resolve(null) : sb.rpc("get_photowall_admin_config", {}),
          fetchFloorplans(),
        ]);

      if (baseRes.status === "rejected") throw baseRes.reason;
      const firstRow = (res) =>
        res.status === "fulfilled" && Array.isArray(res.value) && res.value.length
          ? res.value[0]
          : null;

      const base = firstRow(baseRes);
      const budget = firstRow(budgetRes);
      const checklist = firstRow(checklistRes);
      const openRsvp = firstRow(openRsvpRes);
      const photowall = firstRow(photowallRes);
      const floorplans = floorplansRes.status === "fulfilled" ? floorplansRes.value : [];

      // Only the latest load may commit — a slower stale request must not clobber it.
      if (generation === weddingLoadGeneration.current) {
        setWedding(base ? { ...base, ...(budget || {}), ...(checklist || {}), ...(openRsvp || {}), ...(photowall || {}), floorplans } : base);
      }
    } catch {
      if (generation === weddingLoadGeneration.current) {
        showToast("Failed to load wedding details");
      }
    }
    // A role flip re-creates this callback: helper sign-in uses
    // get_wedding_floorplans instead of the couple-only direct select.
  }, [role]);

  const loadEvents = useCallback(async () => {
    if (isDemoMode) return; // demo events are edited locally, not persisted
    try {
      const rows = await sb.select("wedding_events");
      const sorted = [...rows].sort(
        (a, b) => (a.sort_order - b.sort_order) || String(a.start_time || "").localeCompare(String(b.start_time || ""))
      );
      setWeddingEvents(sorted);
    } catch {
      /* table may not exist yet on un-migrated DBs — leave events empty */
    }
  }, []);

  const loadEventRsvps = useCallback(async () => {
    if (isDemoMode) return;
    try {
      const { data, error } = await supabase
        .from("guest_event_rsvps")
        // responded_at feeds the newest-wins preview in DuplicatesPanel.
        .select("guest_id, event_id, invited, status, meal_choice, dietary_notes, responded_at");
      if (error) throw error;
      const rows = Array.isArray(data) ? data : [];
      setEventRsvps(rows);
      return rows;
    } catch {
      /* table may not exist yet on un-migrated DBs — leave empty */
    }
  }, []);

  // Near-duplicate guests awaiting the couple's decision (#164 follow-up).
  // Couple-only: the RPC is helper-gated and returns zero rows for a helper, so
  // a failure or an un-migrated DB simply leaves the panel hidden.
  const loadDuplicates = useCallback(async () => {
    if (isDemoMode || role === "helper") {
      setDuplicates([]);
      return;
    }
    try {
      const rows = await sb.rpc("get_duplicate_candidates", {});
      setDuplicates(Array.isArray(rows) ? rows : []);
    } catch {
      setDuplicates([]);
    }
  }, [role]);

  useEffect(() => {
    if (!unlocked) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadWedding();
    loadEvents();
    loadDuplicates();
  }, [unlocked, loadWedding, loadEvents, loadDuplicates]);

  // Guests are polled but event answers aren't, so refetch them whenever anyone's
  // RSVP changes. Otherwise the per-event counts lag behind the overall totals.
  const rsvpVersion = guests.map((g) => `${g.id}:${g.rsvp_status}:${g.rsvp_at}`).join();
  useEffect(() => {
    if (!unlocked) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadEventRsvps();
  }, [unlocked, loadEventRsvps, rsvpVersion]);

  const saveWedding = async (form) => {
    if (isDemoMode) {
      setWedding((w) => ({ ...(w || {}), ...form }));
      showToast("Wedding details saved");
      return true;
    }
    try {
      await sb.rpc("upsert_wedding_config", {
        p_bride_name: form.bride_name,
        p_groom_name: form.groom_name,
        p_wedding_date: form.wedding_date,
        p_venue_name: form.venue_name,
        p_venue_address: form.venue_address,
        p_ceremony_time: form.ceremony_time,
        p_dinner_time: form.dinner_time,
        p_tea_ceremony_time: form.tea_ceremony_time || null,
        p_enable_smart_rsvp: !!form.enable_smart_rsvp,
        p_primary_meal_event_id: form.primary_meal_event_id || null,
        p_enable_open_rsvp: !!form.enable_open_rsvp,
        p_rsvp_pin: form.rsvp_pin || "",
        p_enable_photowall: !!form.enable_photowall,
        p_photowall_pin: form.photowall_pin || "",
        p_name_order: cleanNameOrder(form.name_order),
      });
      await loadWedding();
      showToast("Wedding details saved");
      return true;
    } catch {
      showToast("Could not save wedding details — check connection");
      return false;
    }
  };

  // Batch-persist the smart-RSVP event list edited in Wedding Setup (#78).
  const saveEvents = async (draft) => {
    const { toCreate, toUpdate, toDelete } = diffEvents(weddingEvents, draft);
    if (isDemoMode) {
      // Demo mode has no backend — reflect the edited list locally with stable ids.
      setWeddingEvents(draft.filter((e) => String(e.name || "").trim())
        .map((e, i) => ({ ...e, id: e.id || `demo_${i}`, sort_order: i })));
      showToast("Events saved");
      return true;
    }
    if (!wedding?.id) {
      showToast("Save your wedding details first, then add events");
      return false;
    }
    try {
      for (const id of toDelete) await sb.delete("wedding_events", id);
      for (const { id, patch } of toUpdate) await sb.update("wedding_events", id, patch);
      for (const row of toCreate) await sb.insert("wedding_events", { ...row, wedding_id: wedding.id });
      await loadEvents();
      showToast("Events saved");
      return true;
    } catch {
      showToast("Could not save events — check connection");
      return false;
    }
  };

  // Record that invitations were sent (or undo it). Nothing else reads this.
  const markInvitationsSent = async (list, sent) => {
    const targets = needsSentUpdate(list, sent);
    if (targets.length === 0) return;
    const before = new Map(targets.map((g) => [g.id, g.invitation_sent_at ?? null]));
    const at = sent ? new Date().toISOString() : null;
    setGuests((prev) => prev.map((g) => (before.has(g.id) ? { ...g, invitation_sent_at: at } : g)));
    if (!isDemoMode) {
      const { error } = await supabase.from("guests")
        .update({ invitation_sent_at: at }).in("id", [...before.keys()]);
      if (error) {
        setGuests((prev) => prev.map((g) => (before.has(g.id) ? { ...g, invitation_sent_at: before.get(g.id) } : g)));
        showToast("Not saved — check connection");
        return;
      }
    }
    showToast(`${targets.length} invitation${targets.length !== 1 ? "s" : ""} marked as ${sent ? "sent" : "not sent"}`);
  };

  // Manual per-event attendance logging (#78, Phase 6) — the issue's fallback.
  // `patch` is any of { status, meal_choice, dietary_notes }. The mirror trigger
  // keeps the legacy guests columns in sync.
  const setEventResponse = async (guest, eventId, patch) => {
    const mealEventId = wedding?.primary_meal_event_id || null;
    const writeFor = (saved) => eventAnswerWrite(
      guest, eventAnswers(guests, weddingEvents, saved, mealEventId).get(guest.id) || [], eventId, patch,
    );
    // Show what the trigger just did without waiting for the next guest poll.
    const mirror = (saved) => setGuests((prev) => prev.map((g) =>
      g.id === guest.id ? applyRsvpMirror(g, saved, mealEventId) : g));
    if (isDemoMode) {
      const { insert, updates } = writeFor(eventRsvps);
      const next = [
        ...eventRsvps.map((r) => (r.guest_id === guest.id
          ? { ...r, ...updates.find((u) => u.event_id === r.event_id)?.patch } : r)),
        ...insert,
      ];
      setEventRsvps(next);
      mirror(next);
      return;
    }
    try {
      // Work from the latest answers, so this can't overwrite one the guest just gave.
      const latest = await loadEventRsvps();
      if (!latest) throw new Error("event answers unavailable");
      const { insert, updates } = writeFor(latest);
      if (insert.length) {
        // Upsert, because a row may be left over from an old un-invite.
        const { error } = await supabase.from("guest_event_rsvps")
          .upsert(insert, { onConflict: "guest_id,event_id" });
        if (error) throw error;
      }
      for (const { event_id, patch: values } of updates) {
        const { error } = await supabase.from("guest_event_rsvps")
          .update(values).eq("guest_id", guest.id).eq("event_id", event_id);
        if (error) throw error;
      }
      const saved = await loadEventRsvps();
      if (saved) mirror(saved);
    } catch {
      showToast("Could not update attendance — check connection");
    }
  };

  const saveWeddingPage = async (form) => {
    if (isDemoMode) {
      setWedding((w) => ({ ...(w || {}), ...form }));
      showToast("Wedding page saved");
      return true;
    }
    try {
      await sb.rpc("upsert_wedding_page", {
        p_slug:           form.slug,
        p_love_story:     form.love_story,
        p_dress_code:     form.dress_code,
        p_hero_image_url: form.hero_image_url,
        p_hero_focal_point: form.hero_focal_point,
        p_fun_qa:         form.fun_qa,
        p_rsvp_deadline:  form.rsvp_deadline,
        p_is_published:   form.is_published,
        p_meal_options:   form.meal_options,
        p_getting_there:  form.getting_there,
        p_theme:          form.theme,
        p_enable_fun_rsvp_options: form.enable_fun_rsvp_options,
        p_smoking_notice: form.smoking_notice,
        p_parking_notice: form.parking_notice,
        p_extra_notice:   form.extra_notice,
        p_content_translations: form.content_translations,
        p_theme_tokens:   form.theme_tokens,
        p_section_photos: form.section_photos,
        p_lock_rsvp_after_deadline: form.lock_rsvp_after_deadline,
        p_wedding_timezone: form.wedding_timezone,
      });
      await loadWedding();
      showToast("Wedding page saved");
      return true;
    } catch {
      showToast("Could not save wedding page — check connection");
      return false;
    }
  };

  const saveBudgetConfig = async ({ overall_budget_cap, budget_categories }) => {
    if (isDemoMode) {
      setWedding((w) => ({ ...(w || {}), overall_budget_cap, budget_categories }));
      showToast("Budget settings saved");
      return true;
    }
    try {
      await sb.rpc("upsert_budget_config", {
        p_overall_budget_cap: overall_budget_cap,
        p_budget_categories: budget_categories,
      });
      await loadWedding();
      showToast("Budget settings saved");
      return true;
    } catch {
      showToast("Could not save budget settings — check connection");
      return false;
    }
  };

  const saveRunsheet = async ({ runsheet, is_runsheet_published }) => {
    if (isDemoMode) {
      setWedding((w) => ({ ...(w || {}), runsheet, is_runsheet_published }));
      return true;
    }
    try {
      await sb.rpc("upsert_runsheet", {
        p_runsheet: runsheet,
        p_is_runsheet_published: is_runsheet_published,
      });
      setWedding((w) => ({ ...(w || {}), runsheet, is_runsheet_published }));
      return true;
    } catch {
      showToast("Could not save runsheet — check connection");
      return false;
    }
  };

  // Floorplan snapshots (#162) — couple-only write via the upsert_floorplans
  // RPC (helper calls fail with 42501; the UI never offers them the controls).
  const saveFloorplans = async (floorplans) => {
    if (isDemoMode) {
      setWedding((w) => ({ ...(w || {}), floorplans }));
      return true;
    }
    try {
      await sb.rpc("upsert_floorplans", { p_floorplans: floorplans });
      setWedding((w) => ({ ...(w || {}), floorplans }));
      return true;
    } catch {
      showToast("Could not save floorplans — check connection");
      return false;
    }
  };

  const saveChecklistConfig = async ({ checklist }) => {
    if (isDemoMode) {
      setWedding((w) => ({ ...(w || {}), checklist }));
      return true;
    }
    try {
      await sb.rpc("upsert_checklist_config", { p_checklist: checklist });
      setWedding((w) => ({ ...(w || {}), checklist }));
      return true;
    } catch {
      showToast("Could not save checklist — check connection");
      return false;
    }
  };

  // Auto-open setup modal on first launch (no wedding row yet).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (wedding === null) setSetupOpen(true);
  }, [wedding]);

  // Personalise the browser tab title once we know the couple's names.
  useEffect(() => {
    const couple = coupleName(wedding);
    if (couple) {
      document.title = `${couple} · Wedding Planner`;
    }
  }, [wedding]);

  // Guest-uploaded receipts (only when signed in + a real database is present).
  const loadSubmissions = useCallback(async () => {
    if (isDemoMode) return;
    try {
      const data = await sb.listSubmissions();
      if (Array.isArray(data)) setSubmissions(data);
    } catch { /* a transient poll failure is fine; the next tick retries */ }
  }, []);

  useEffect(() => {
    if (!unlocked || isDemoMode) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadSubmissions();
    const unsub = sb.subscribeToChanges("submissions", loadSubmissions);
    return unsub;
  }, [unlocked, loadSubmissions]);

  // On a failed write, keep the optimistic value (don't yank it back — a wifi
  // blip mid-tap shouldn't undo what the helper just did) and warn them. The
  // next clean poll reconciles against the server.
  const syncFail = (msg) => { showToast(msg || "Not saved — check connection"); };

  // Optimistically apply `updated` to a guest, then persist `patch`. The id is
  // held in pendingIds for the duration of the write so the poll won't clobber
  // it (see loadGuests). Returns true on success.
  const persist = async (id, patch, updated) => {
    setGuests((g) => g.map((x) => (x.id === id ? updated : x)));
    if (isDemoMode) return true;
    pendingIds.current.add(id);
    try {
      await sb.update("guests", id, patch);
      return true;
    } catch {
      syncFail();
      return false;
    } finally {
      pendingIds.current.delete(id);
    }
  };

  // Apply a check-in optimistically, then persist via the set_guest_checkin RPC.
  // The RPC (not a direct guests UPDATE) is what lets the helper account check
  // guests in after #92 removed its direct write on guests. On success we
  // reconcile checked_in_at with the exact server timestamp. Returns true on
  // success. Mirrors `persist`'s pendingIds/optimistic pattern.
  const persistCheckin = async (guest, checkedIn) => {
    const updated = applyCheckin(guest, checkedIn, new Date().toISOString());
    setGuests((g) => g.map((x) => (x.id === guest.id ? updated : x)));
    if (isDemoMode) return true;
    pendingIds.current.add(guest.id);
    try {
      const at = await sb.setCheckin(guest.id, checkedIn);
      setGuests((g) => g.map((x) => (x.id === guest.id ? { ...x, checked_in_at: at ?? null } : x)));
      return true;
    } catch {
      syncFail();
      return false;
    } finally {
      pendingIds.current.delete(guest.id);
    }
  };

  // Toggle check-in (undoable). Checking a guest IN with angbao enabled opens
  // the "🧧 received?" prompt so the receptionist never forgets to ask (#151).
  const toggleCheckIn = async (guest) => {
    const checkingIn = !guest.checked_in;
    const ok = await persistCheckin(guest, checkingIn);
    if (ok) {
      if (shouldPromptAngbao(guest, checkingIn, ANGBAO_ENABLED)) {
        setAngbaoPrompt(guest);
      }
      showToast(
        checkingIn ? `✓ ${guest.name} checked in` : `${guest.name} unchecked`,
        () => { setToast(null); persistCheckin(guest, guest.checked_in); }
      );
    }
  };

  // Mint (or re-read) a guest's lucky-draw number once their angbao is
  // confirmed. A guest who already holds a number keeps it; since #150 the pool
  // is reusable — unmarking releases the number (releaseDraw below) and a
  // re-mark mints the lowest free number afresh. Returns the number, or null if
  // it could not be assigned.
  const mintDraw = async (guest) => {
    if (guest.draw_number) return guest.draw_number;
    let n;
    if (isDemoMode) {
      n = nextFreeDraw(guests);
    } else {
      try { n = await sb.assignDraw(guest.id); }
      catch { syncFail("Lucky-draw number not assigned — check connection"); return null; }
    }
    setGuests((g) => g.map((x) => (x.id === guest.id ? { ...x, draw_number: n } : x)));
    return n;
  };

  // Set a guest's angbao-received state (both roles, #151). Routes through the
  // set_guest_angbao_received security-definer RPC — the helper's one sanctioned
  // angbao write (boolean only; amounts never enter its projection). Receiving
  // auto-checks the guest in and mints the lucky-draw number; clearing zeroes
  // the amount and releases the number (#150 pool) but keeps the guest checked
  // in. Undoable: undo flips the state back (a re-receive may mint a different
  // number) and, for the couple, restores the previously entered amount (helper
  // rows carry no amount, so their undo skips that naturally).
  const setAngbao = async (guest, received) => {
    const updated = applyAngbaoReceived(guest, received, new Date().toISOString());
    setGuests((g) => g.map((x) => (x.id === guest.id ? updated : x)));
    let drawN = updated.draw_number;
    if (isDemoMode) {
      if (received && !drawN) {
        drawN = nextFreeDraw(guests);
        setGuests((g) => g.map((x) => (x.id === guest.id ? { ...x, draw_number: drawN } : x)));
      }
    } else {
      pendingIds.current.add(guest.id);
      try {
        const row = await sb.setAngbaoReceived(guest.id, received);
        drawN = row?.draw_number ?? null;
        setGuests((g) => g.map((x) => (x.id === guest.id ? { ...x, draw_number: drawN, checked_in_at: row?.checked_in_at ?? x.checked_in_at } : x)));
      } catch {
        syncFail();
        setGuests((g) => g.map((x) => (x.id === guest.id ? guest : x)));
        pendingIds.current.delete(guest.id);
        return;
      } finally {
        pendingIds.current.delete(guest.id);
      }
    }
    const undo = async () => {
      setToast(null);
      await setAngbao(updated, !received);
      if (!received && guest.angbao_amount) {
        // Clearing zeroed the amount server-side; put the couple's previously
        // entered amount back after the undo re-receive.
        setGuests((g) => g.map((x) => (x.id === guest.id ? { ...x, angbao_amount: guest.angbao_amount } : x)));
        if (!isDemoMode) {
          try { await sb.update("guests", guest.id, { angbao_amount: guest.angbao_amount }); }
          catch { syncFail(); }
        }
      }
    };
    showToast(
      received
        ? (drawN ? `🧧 ${guest.name} — angbao received · Draw #${drawN}` : `🧧 ${guest.name} — angbao received`)
        : `${guest.name} — angbao cleared`,
      undo
    );
  };

  const switchMode = (newMode) => {
    setMode(newMode);
    // Reset to a valid view for the chosen mode
    setView(newMode === "planning" ? "rsvp" : "guests");
  };

  // Generic optimistic update used by RsvpTab and SeatingTab for RSVP/seating edits.
  // Returns true on success, false if the write failed (mirrors persist()), so
  // callers like RsvpTab.saveEdit can avoid a false "saved" confirmation.
  const updateGuest = async (id, patch) => {
    setGuests((g) => g.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    if (isDemoMode) return true;
    try {
      await sb.update("guests", id, patch);
      return true;
    } catch {
      showToast("Not saved — check connection");
      return false;
    }
  };

  // Update angbao amount. Optimistic locally + debounced persist (~400ms) so a
  // helper typing "200" fires one write, not three, and the poll can't eat
  // keystrokes mid-type (id stays pending until the debounced write lands).
  const updateAmount = (guest, amount) => {
    const val = cleanAmount(amount);
    setGuests((g) => g.map((x) => (x.id === guest.id ? { ...x, angbao_amount: val } : x)));
    if (isDemoMode) return;
    pendingIds.current.add(guest.id);
    clearTimeout(amountTimers.current[guest.id]);
    amountTimers.current[guest.id] = setTimeout(async () => {
      try {
        await sb.update("guests", guest.id, { angbao_amount: val });
      } catch {
        syncFail();
      } finally {
        pendingIds.current.delete(guest.id);
      }
    }, 400);
  };

  // ── Guest-upload review (Submissions tab) ───────────────────────────────────
  const openApprove = (sub) => {
    setApproveSub(sub);
    setApproveSearch("");
    setApproveAmount(sub.claimed_amount ? String(sub.claimed_amount) : "");
    setModal("approve");
  };

  // Confirm a submission against a guest: mark them given + amount, mint their
  // lucky-draw number, and close out the submission.
  const finalizeApproval = async (sub, guest, amount) => {
    const val = cleanAmount(amount);
    const updated = { ...guest, angbao_given: true, angbao_amount: val };
    const ok = await persist(guest.id, { angbao_given: true, angbao_amount: val }, updated);
    if (!ok) return;
    const n = await mintDraw(updated);
    try { await sb.update("submissions", sub.id, { status: "approved", matched_guest_id: guest.id }); }
    catch { syncFail("Submission status not saved — check connection"); }
    setSubmissions((s) => s.map((x) => (x.id === sub.id ? { ...x, status: "approved", matched_guest_id: guest.id } : x)));
    setModal(null); setApproveSub(null);
    showToast(n ? `🧧 ${guest.name} approved · Draw #${n}` : `🧧 ${guest.name} approved`);
  };

  // The uploader isn't on the guest list yet — create the guest, then approve.
  // Submissions only exist with a real database, so this never runs in demo mode.
  const approveAsNewGuest = async () => {
    if (isDemoMode) return;
    const sub = approveSub;
    const data = {
      name: cleanName(sub.guest_name), table_number: "1", notes: "", party: "",
      is_vip: false, checked_in: false, checked_in_at: null, angbao_given: false, angbao_amount: 0,
    };
    let guest;
    try {
      const res = await sb.insert("guests", data);
      guest = Array.isArray(res) ? res[0] : null;
      if (guest) setGuests((g) => [...g, guest]);
    } catch { return syncFail("Could not add guest — check connection"); }
    if (guest) finalizeApproval(sub, guest, approveAmount);
  };

  const rejectSubmission = async (sub) => {
    if (!isDemoMode) {
      try { await sb.update("submissions", sub.id, { status: "rejected" }); }
      catch { return syncFail("Submission status not saved — check connection"); }
    }
    setSubmissions((s) => s.map((x) => (x.id === sub.id ? { ...x, status: "rejected" } : x)));
    showToast("Submission rejected");
  };

  const viewReceipt = async (sub) => {
    try { window.open(await sb.receiptUrl(sub.receipt_path), "_blank", "noopener"); }
    catch { showToast("Could not open receipt"); }
  };

  // Save guest (add/edit)
  const saveGuest = async () => {
    if (!cleanName(form.name)) { setFormNameError("Please enter a guest name"); return; }
    setFormNameError("");
    const data = {
      name: cleanName(form.name),
      table_number: cleanTable(form.table_number),
      notes: cleanNotes(form.notes),
      party: cleanParty(form.party),
      is_vip: form.is_vip,
      checked_in: editGuest?.checked_in || false,
      checked_in_at: editGuest?.checked_in_at || null,
      angbao_given: editGuest?.angbao_given || false,
      angbao_amount: editGuest?.angbao_amount || 0,
      draw_number: editGuest?.draw_number ?? null,
    };
    try {
      if (editGuest) {
        const updated = { ...editGuest, ...data };
        setGuests((g) => g.map((x) => (x.id === editGuest.id ? updated : x)));
        if (!isDemoMode) {
          pendingIds.current.add(editGuest.id);
          try { await sb.update("guests", editGuest.id, data); }
          finally { pendingIds.current.delete(editGuest.id); }
        }
        showToast("Guest updated");
      } else {
        const newGuest = { ...data, id: isDemoMode ? Date.now() : undefined };
        if (!isDemoMode) {
          const res = await sb.insert("guests", data);
          if (Array.isArray(res)) setGuests((g) => [...g, res[0]]);
        } else {
          setGuests((g) => [...g, newGuest]);
        }
        showToast("Guest added");
      }
    } catch (err) {
      console.error("[saveGuest] failed:", err);
      return syncFail("Could not save guest — check connection");
    }
    setModal(null);
    setEditGuest(null);
    setForm({ name: "", table_number: "", notes: "", party: "", is_vip: false });
  };

  // Open the confirmation modal for one or more guests. `onDone` lets the
  // caller clean up once the delete is actually confirmed (the RSVP tab clears
  // its selection) — cancelling leaves the selection untouched.
  const askDelete = (list, onDone) => {
    setPendingDeletes(list);
    // Stored in a thunk: useState would call a bare function as an updater.
    setOnDeleteConfirmed(() => onDone || null);
    setDeleteConfirmText("");
    setModal("delete-confirm");
  };

  const closeDeleteModal = () => {
    setModal(null);
    setPendingDeletes([]);
    setOnDeleteConfirmed(null);
  };

  const confirmDelete = () => {
    deleteGuests(pendingDeletes);
    if (onDeleteConfirmed) onDeleteConfirmed();
    closeDeleteModal();
  };

  // A bulk delete always demands the typed confirmation, whatever the
  // "Require typing DELETE" preference says — one stray click shouldn't clear
  // a dozen guests. The preference still governs the single-guest case.
  const deleteNeedsTyping = safeDeleteEnabled || pendingDeletes.length > 1;
  const deleteBlocked = deleteNeedsTyping && deleteConfirmText !== "DELETE";
  // How many rows actually leave, counting plus-ones the DB cascade takes.
  const deleteTotalRows = pendingDeletes.length
    ? resolveDeletion(new Set(pendingDeletes.map((g) => g.id)), guests).removedIds.length
    : 0;

  // Delete one or more guests — optimistic removal with an Undo toast (no
  // blocking native confirm(), which is jarring in mobile in-app browsers).
  // The RSVP tab's multi-select (#178) passes many; every other caller passes
  // one. `roots` are the rows to actually delete: guests.primary_guest_id
  // cascades, so a selected plus-one whose primary is also going needs no call
  // of its own, but its id is still in removedIds so the list repaints at once.
  const deleteGuests = async (list) => {
    setActivePopup(null);
    const { roots, removedIds } = resolveDeletion(new Set(list.map((g) => g.id)), guests);
    // Nothing left to delete — another device got there first between the
    // confirmation and the click. Say so rather than no-op silently.
    if (roots.length === 0) {
      if (list.length > 0) showToast("Already removed");
      return;
    }
    const gone = new Set(removedIds);
    setGuests((g) => g.filter((x) => !gone.has(x.id)));
    if (!isDemoMode) {
      const results = await Promise.allSettled(roots.map((g) => sb.delete("guests", g.id)));
      // Any failure and the local list is now lying — syncFail's refetch
      // repaints the truth, so don't offer an Undo for a delete that may not
      // have happened.
      if (results.some((r) => r.status === "rejected")) {
        return syncFail("Could not remove guest — check connection");
      }
    }
    const label = roots.length === 1
      ? `${roots[0].name} removed`
      : `${roots.length} guests removed`;
    showToast(label, () => undoDeletes(roots));
  };

  // Fold a near-duplicate guest into the canonical one. Unlike every other
  // guest write in this file, this goes through a security-definer RPC: the
  // merge spans guests, guest_event_rsvps and submissions and has to be
  // atomic, and `sb` has no transaction helper. The RPC snapshots the deleted
  // row into guest_merges, so a wrong merge is recoverable.
  //
  // No optimistic update — the server decides what survives, so both rows are
  // held in pendingIds until the refetch lands, keeping the 5 s poll from
  // showing a half-merged state.
  const mergeGuests = async (canonicalId, duplicateId) => {
    if (isDemoMode) return false;
    pendingIds.current.add(canonicalId);
    pendingIds.current.add(duplicateId);
    try {
      await sb.rpc("merge_guests", {
        p_canonical_id: canonicalId,
        p_duplicate_id: duplicateId,
      });
      // Inside the try so pendingIds still covers the refetch — releasing the
      // guard first would let the 5 s poll land in between and paint a
      // half-merged list. Both loaders swallow their own errors, so they cannot
      // trip the catch below and mislabel a successful merge as a failure.
      await loadGuests();
      await loadEventRsvps();
    } catch {
      syncFail("Could not merge guests — check connection");
      return false;
    } finally {
      pendingIds.current.delete(canonicalId);
      pendingIds.current.delete(duplicateId);
    }
    await loadDuplicates();
    showToast("Guests merged");
    return true;
  };

  // "Not a duplicate" — remembers the pair so it stops being offered.
  const dismissDuplicate = async (guestA, guestB) => {
    if (isDemoMode) return;
    // Direction-agnostic: two self-registered walk-ins that match each other are
    // offered as one pair, but the server stores the dismissal canonically —
    // filtering only the clicked direction could strand its mirror on screen.
    setDuplicates((d) =>
      d.filter(
        (c) =>
          !(
            (c.duplicate_id === guestA && c.canonical_id === guestB) ||
            (c.duplicate_id === guestB && c.canonical_id === guestA)
          )
      )
    );
    try {
      await sb.rpc("dismiss_duplicate_pair", { p_guest_a: guestA, p_guest_b: guestB });
    } catch {
      syncFail("Could not save — check connection");
      await loadDuplicates();
    }
  };

  // Undo a delete by re-inserting the guests (new ids are assigned by the DB).
  // Only the rows that were explicitly deleted come back — plus-ones the DB
  // cascade took with a primary do not. That has always been true of the
  // single-guest undo; the confirm modal now says so out loud (#178).
  const undoDeletes = async (list) => {
    setToast(null);
    for (const guest of list) await restoreGuest(guest);
  };

  const restoreGuest = async (guest) => {
    const data = {
      name: guest.name,
      table_number: guest.table_number,
      notes: guest.notes || "",
      party: guest.party || "",
      is_vip: guest.is_vip || false,
      checked_in: guest.checked_in || false,
      checked_in_at: guest.checked_in_at || null,
      angbao_given: guest.angbao_given || false,
      angbao_amount: guest.angbao_amount || 0,
      draw_number: guest.draw_number ?? null,
    };
    if (isDemoMode) {
      setGuests((g) => [...g, { ...data, id: Date.now() }]);
      return;
    }
    try {
      const res = await sb.insert("guests", data);
      if (Array.isArray(res)) setGuests((g) => [...g, res[0]]);
    } catch { syncFail("Could not restore guest — check connection"); }
  };

  const resetSeating = async () => {
    setGuests((g) => g.map((x) => ({ ...x, table_id: null, table_number: "" })));
    if (!isDemoMode) {
      try {
        const { error } = await supabase.from("guests").update({ table_id: null, table_number: "" }).not("id", "is", null);
        if (error) throw error;
      } catch { syncFail("Could not reset seating — check connection"); }
    }
    showToast("All seat assignments cleared");
  };

  // CSV import
  const importCSV = async () => {
    const parsed = parseCSV(csvText);
    if (!parsed.length) { showToast("No valid guests found in CSV"); return; }
    const { unique, skipped } = dedupeGuestImports(parsed, guests);
    if (!unique.length) {
      showToast(`All ${parsed.length} ${parsed.length === 1 ? "guest is" : "guests are"} already in the list — nothing imported`);
      return;
    }
    if (isDemoMode) {
      const newGuests = unique.map((g, i) => ({ ...g, id: Date.now() + i }));
      setGuests((prev) => [...prev, ...newGuests]);
    } else {
      setSyncing(true);
      try {
        for (const g of unique) await sb.insert("guests", g);
        await loadGuests();
      } catch {
        setSyncing(false);
        return syncFail("CSV import failed partway — check connection");
      }
      setSyncing(false);
    }
    setModal(null);
    setCsvText("");
    showToast(
      `${unique.length} ${unique.length === 1 ? "guest" : "guests"} imported` +
        (skipped.length ? `, ${skipped.length} ${skipped.length === 1 ? "duplicate" : "duplicates"} skipped` : "")
    );
  };

  // Trigger a browser download of `content` as `filename`.
  const download = (content, filename, type) => {
    const blob = new Blob([content], { type });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // Export CSV (cells are escaped against spreadsheet formula injection in toCSV).
  const exportCSV = () => {
    const prefix = coupleName(wedding, { sep: "-", fallback: "wedding" })
      .toLowerCase().replace(/\s+/g, "-");
    download(toCSV(guests), `${prefix}-attendance.csv`, "text/csv");
  };

  // Lossless JSON backup of the raw guest rows — the safety net before/during
  // the event (the CSV export drops id/party and reformats times).
  const backupJSON = () => {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    download(JSON.stringify(guests, null, 2), `wedding-backup-${stamp}.json`, "application/json");
    showToast(`Backed up ${guests.length} guests`);
  };

  // Filtered guests
  const filtered = guests.filter((g) => {
    if (mode === "dday" && g.rsvp_status !== "confirmed") return false;
    const matchSearch = guestMatchesSearch(g, search);
    const matchFilter =
      filter === "all" ? true :
      filter === "arrived" ? g.checked_in :
      filter === "pending" ? !g.checked_in :
      filter === "angbao" ? g.angbao_given : true;
    return matchSearch && matchFilter;
  });

  // Stats
  // Plus-ones (#38) are child guest rows; "invitation" stats count primaries,
  // headcount counts every confirmed body.
  const primaryGuests = guests.filter((g) => !g.primary_guest_id);
  const total = primaryGuests.length;
  const arrived = guests.filter((g) => g.checked_in).length;
  // Ang-bao is given per invitation, so scope to primaries (keeps "Still Pending"
  // = total - angbaoCount non-negative and consistent with `total`).
  const angbaoTotal = primaryGuests.filter((g) => g.angbao_given).reduce((s, g) => s + (g.angbao_amount || 0), 0);
  const angbaoCount = primaryGuests.filter((g) => g.angbao_given).length;
  const pendingSubs = submissions.filter((s) => s.status === "pending").length;
  const rsvpConfirmed = primaryGuests.filter((g) => g.rsvp_status === "confirmed").length;
  const rsvpPending = primaryGuests.filter((g) => g.rsvp_status === "pending").length;
  const rsvpHeadcount = guests.filter((g) => g.rsvp_status === "confirmed").length;

  // Table groups — only guests with an assignment; in d-day mode filtered already excludes non-confirmed
  const tables = {};
  filtered.forEach((g) => {
    if (!g.table_number) return;
    if (!tables[g.table_number]) tables[g.table_number] = [];
    tables[g.table_number].push(g);
  });

  // Derive side color per table from first guest with a party value
  const tableSide = {};
  Object.keys(tables).forEach((tNum) => {
    const sideGuest = tables[tNum].find((g) => g.party === "bride" || g.party === "groom");
    tableSide[tNum] = sideGuest ? sideGuest.party : null;
  });

  // Days until (or since) the wedding, derived from the DB date string to avoid
  // timezone shifts that Date() would introduce on a bare "YYYY-MM-DD".
  const daysUntilWedding = (() => {
    if (!wedding?.wedding_date) return null;
    const [wy, wm, wd] = wedding.wedding_date.split("-").map(Number);
    const today = new Date();
    const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
    const weddingUtc = Date.UTC(wy, wm - 1, wd);
    return Math.round((weddingUtc - todayUtc) / 86_400_000);
  })();

  if (!unlocked) {
    return (
      <>
        <div className="pin-screen">
          <div className="pin-logo">♡ Wedding Day</div>
          <div className="pin-sub">Guest Attendance Tracker</div>
          {!selectedRole ? (
            <div className="pin-box">
              <div className="pin-label">Who are you signing in as?</div>
              <div className="pin-role-btns">
                <button className="pin-role-btn" onClick={() => setSelectedRole("couple")}>
                  <span className="pin-role-icon">💑</span>
                  <span className="pin-role-name">Couple</span>
                  <span className="pin-role-desc">Full access</span>
                </button>
                <button className="pin-role-btn" onClick={() => setSelectedRole("helper")}>
                  <span className="pin-role-icon">💐</span>
                  <span className="pin-role-name">Bridal Team</span>
                  <span className="pin-role-desc">D-Day controls</span>
                </button>
              </div>
            </div>
          ) : (
            <form className="pin-box" onSubmit={unlock}>
              <button type="button" className="pin-back" onClick={() => { setSelectedRole(null); setAccessCode(""); setPinError(""); setPinFailCount(0); setPinLocked(false); }}>
                ← Back
              </button>
              <div className="pin-label">
                {selectedRole === "couple" ? "Enter couple access code" : "Enter bridal team access code"}
              </div>
              <input
                className="pin-input"
                type="password"
                autoFocus
                value={accessCode}
                onChange={(e) => { setAccessCode(e.target.value); setPinError(""); }}
                placeholder="Access code"
                autoComplete="current-password"
              />
              <button type="submit" className="pin-unlock" disabled={unlocking || !accessCode || pinLocked}>
                {unlocking ? "Checking…" : "Unlock"}
              </button>
              <div className="pin-error">{pinError}</div>
            </form>
          )}
          {ANGBAO_ENABLED && (
            <Link to="/pay" className="pin-paylink">
              Send a gift · Ang-Bao →
            </Link>
          )}
        </div>
      </>
    );
  }

  return (
    <>
      <div className="app">

        {/* HEADER */}
        <header className="header">
          <div className="header-left">
            <div className="header-title">
              {wedding === undefined
                ? "♡ —"
                : `♡ ${coupleName(wedding, {
                    fallback: mode === "planning" ? "Wedding Planner" : "Wedding Day",
                  })}`}
            </div>
            <div className="header-subtitle">
              {mode === "planning" ? "RSVP & Seating Plan" : "Guest Attendance Tracker"}
            </div>
          </div>
          <div className="header-stats">
            {isDemoMode && <span className="demo-badge">Demo Mode</span>}
            {daysUntilWedding !== null && (
              <div className="stat-pill" style={daysUntilWedding === 0 ? { borderColor: "var(--gold)", background: "rgba(201,168,76,0.15)" } : {}}>
                <span className="num">
                  {daysUntilWedding === 0 ? "🎊" : daysUntilWedding > 0 ? daysUntilWedding : Math.abs(daysUntilWedding)}
                </span>
                <span className="lbl">
                  {daysUntilWedding === 0 ? "Today!" : daysUntilWedding > 0 ? "Days to go" : "Days ago"}
                </span>
              </div>
            )}
            {mode === "planning" ? (
              <>
                <div className="stat-pill">
                  <span className="num">{rsvpConfirmed}/{total}</span>
                  <span className="lbl">Confirmed</span>
                </div>
                <div className="stat-pill">
                  <span className="num">{rsvpHeadcount}</span>
                  <span className="lbl">Headcount</span>
                </div>
                <div className="stat-pill">
                  <span className="num">{rsvpPending}</span>
                  <span className="lbl">Pending</span>
                </div>
              </>
            ) : (
              <>
                <div className="stat-pill">
                  <span className="num">{arrived}/{guests.length}</span>
                  <span className="lbl">Arrived</span>
                </div>
                <div className="stat-pill">
                  <span className="num">{guests.length > 0 ? Math.round((arrived / guests.length) * 100) : 0}%</span>
                  <span className="lbl">Attendance</span>
                </div>
                {ANGBAO_ENABLED && role !== "helper" && (
                  <div className="stat-pill">
                    {/* Count + running total — carries the headline figure from
                        the retired Angbao Tracker view (#151). Couple-only. */}
                    <span className="num">🧧 {angbaoCount} · ${angbaoTotal.toLocaleString()}</span>
                    <span className="lbl">Angbaos</span>
                  </div>
                )}
              </>
            )}
            {role !== "helper" && (
              <button className="gear-btn" onClick={() => setSetupOpen(true)} title="Wedding Setup" aria-label="Wedding Setup">
                <Icon.Settings />
              </button>
            )}
            {role !== "helper" && (
              <div className="mode-toggle">
                <button className={`mode-btn ${mode === "planning" ? "active" : ""}`} onClick={() => switchMode("planning")}>
                  📋 Planning
                </button>
                <button className={`mode-btn ${mode === "dday" ? "active" : ""}`} onClick={() => switchMode("dday")}>
                  💒 D-Day
                </button>
              </div>
            )}
            {!isDemoMode && (
              <button className="gear-btn" onClick={signOut} title="Sign out" aria-label="Sign out">
                <Icon.LogOut />
              </button>
            )}
          </div>
        </header>

        {/* VIEW TABS */}
        <div className="view-tabs">
          {mode === "planning" ? (
            <>
              <button className={`view-tab ${view === "rsvp" ? "active" : ""}`} onClick={() => setView("rsvp")}>
                <Icon.Mail /> RSVP
              </button>
              <button className={`view-tab ${view === "seating" ? "active" : ""}`} onClick={() => setView("seating")}>
                <Icon.Users /> Seating Plan
              </button>
              <button className={`view-tab ${view === "wedding-page" ? "active" : ""}`} onClick={() => setView("wedding-page")}>
                <Icon.Star /> Wedding Page
              </button>
              <button className={`view-tab ${view === "wishes-wrapped" ? "active" : ""}`} onClick={() => setView("wishes-wrapped")}>
                ✨ Wishes Wrapped
              </button>
              {role === "couple" && (
                <button className={`view-tab ${view === "budget" ? "active" : ""}`} onClick={() => setView("budget")}>
                  💰 Budget
                </button>
              )}
              {role === "couple" && (
                <button className={`view-tab ${view === "checklist" ? "active" : ""}`} onClick={() => setView("checklist")}>
                  ✅ Checklist
                </button>
              )}
              {role === "couple" && (
                <button className={`view-tab ${view === "photowall" ? "active" : ""}`} onClick={() => setView("photowall")}>
                  📸 Photowall
                </button>
              )}
              <button className={`view-tab ${view === "runsheet" ? "active" : ""}`} onClick={() => setView("runsheet")}>
                📋 Runsheet
              </button>
            </>
          ) : (
            <>
              <button className={`view-tab ${view === "guests" ? "active" : ""}`} onClick={() => setView("guests")}>
                <Icon.Check /> Guest List
              </button>
              <button className={`view-tab ${view === "tables" ? "active" : ""}`} onClick={() => setView("tables")}>
                <Icon.Table /> Tables
              </button>
              {/* The separate Angbao Tracker tab is gone (#151): the Guest List
                  is the single merged D-Day dashboard for both roles. */}
              {ANGBAO_ENABLED && !isDemoMode && role !== "helper" && (
                <button className={`view-tab ${view === "submissions" ? "active" : ""}`} onClick={() => setView("submissions")}>
                  <Icon.Upload /> Submissions
                  {pendingSubs > 0 && <span className="sub-pill">{pendingSubs}</span>}
                </button>
              )}
              <button className={`view-tab ${view === "runsheet" ? "active" : ""}`} onClick={() => setView("runsheet")}>
                📋 Runsheet
              </button>
              {/* D-Day presentation tabs (#149) — view-only filler content for
                  the projector, available to BOTH roles so helpers can run
                  them without the couple logging in. */}
              {PHOTOWALL_ENABLED && (
                <button className={`view-tab ${view === "photowall-live" ? "active" : ""}`} onClick={() => setView("photowall-live")}>
                  📸 Photowall
                </button>
              )}
              <button
                className={`view-tab ${view === "wishes-wrapped" ? "active" : ""}`}
                onClick={() => {
                  setView("wishes-wrapped");
                  // Re-fetch on every open so late RSVPs still show up during
                  // the event; stale data stays on screen while it refreshes.
                  if (role === "helper" && !isDemoMode) {
                    sb.getWishesGuests().then(setWishesGuests).catch(() => syncFail("Could not load wishes — check connection"));
                  }
                }}
              >
                ✨ Wishes
              </button>
            </>
          )}
        </div>

        {/* TOOLBAR */}
        <div className="toolbar">
          {mode === "dday" && (view === "guests" || view === "tables") && (
            <>
              <div className="search-wrap">
                <Icon.Search />
                <input className="search-input" placeholder="Search name, table, or #draw-number…" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <div className="filter-tabs">
                {[
                  ["all", "All", guests.length],
                  ["arrived", "Arrived", arrived],
                  ["pending", "Pending", guests.length - arrived],
                  ...(ANGBAO_ENABLED ? [["angbao", "🧧 Gave", angbaoCount]] : []),
                ].map(([k, l, count]) => (
                  <button key={k} className={`filter-tab ${filter === k ? "active" : ""}`} onClick={() => setFilter(k)}>
                    {l} <span className="filter-tab-count">({count})</span>
                  </button>
                ))}
              </div>
            </>
          )}
          {((mode === "planning" && view === "rsvp") || (mode === "dday" && view === "guests")) && role !== "helper" && (
            <>
              <button className="btn btn-outline" onClick={() => { setModal("upload"); }}>
                <Icon.Upload /> Import CSV
              </button>
              <button className="btn btn-gold" onClick={() => { setEditGuest(null); setForm({ name: "", table_number: "", notes: "", party: "", is_vip: false }); setModal("add"); }}>
                <Icon.Plus /> Add Guest
              </button>
            </>
          )}
          {mode === "dday" && view !== "photowall-live" && view !== "wishes-wrapped" && (
            <>
              {role !== "helper" && (
                <>
                  <button className="btn btn-outline btn-sm" onClick={exportCSV} title="Export CSV"><Icon.Download /></button>
                  <button className="btn btn-outline btn-sm" onClick={backupJSON} title="Backup (JSON)">Backup</button>
                </>
              )}
              <button className="btn btn-outline btn-sm" onClick={loadGuests} title="Refresh"><Icon.Refresh /></button>
            </>
          )}
        </div>

        {/* CONTENT */}
        <div className="content">
          <Suspense fallback={TAB_FALLBACK}>
          {isDemoMode && (
            <div className="setup-panel">
              <div className="setup-title">🔧 Connect to Supabase for multi-device sync</div>
              <p style={{color:"rgba(255,255,255,0.5)", fontSize:"13px"}}>Currently in demo mode. Follow these steps to enable real-time multi-device tracking:</p>
              <div className="setup-steps">
                <div className="setup-step"><div className="step-num">1</div><div className="step-text">Go to <strong style={{color:"var(--gold-light)"}}>supabase.com</strong> → create a free project</div></div>
                <div className="setup-step"><div className="step-num">2</div><div className="step-text">In the SQL Editor, run: <code>create table guests (id uuid default gen_random_uuid() primary key, name text, table_number int, checked_in boolean default false, checked_in_at timestamptz, angbao_given boolean default false, angbao_amount numeric default 0, notes text, is_vip boolean default false);</code></div></div>
                <div className="setup-step"><div className="step-num">3</div><div className="step-text">Also run: <code>alter table guests enable row level security; create policy "public" on guests for all using (true) with check (true);</code></div></div>
                <div className="setup-step"><div className="step-num">4</div><div className="step-text">Copy your <strong style={{color:"var(--gold-light)"}}>Project URL</strong> and <strong style={{color:"var(--gold-light)"}}>anon key</strong> from Settings → API, and set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in your <code>.env</code> file</div></div>
              </div>
            </div>
          )}

          {loading ? (
            <div className="empty"><div className="empty-icon">⏳</div><div className="empty-text">Loading guests…</div></div>
          ) : guestLoadError && guests.length === 0 && view !== "wedding-page" && view !== "wishes-wrapped" && view !== "photowall-live" && view !== "budget" && view !== "submissions" ? (
            // Only block guest-dependent views. Wedding Page (renders from `wedding`),
            // Wishes Wrapped (own empty state), Budget (vendors/config) and Submissions
            // don't need the guest list, so a guest-load error shouldn't hide them.
            <div className="empty">
              <div className="empty-icon">⚠️</div>
              <div className="empty-text">Could not load guests</div>
              <div className="empty-sub">Check your connection, then <button className="btn btn-outline btn-sm" style={{ marginLeft: 8 }} onClick={loadGuests}>Retry</button></div>
            </div>
          ) : view === "guests" ? (
            <div className="guest-grid">
              {filtered.length === 0 ? (
                <div className="empty">
                  <div className="empty-icon">🌸</div>
                  <div className="empty-text">No guests found</div>
                  <div className="empty-sub">Try a different search or add guests above</div>
                </div>
              ) : filtered.map((g) => (
                <div key={g.id} className={`guest-card ${g.checked_in ? "checked-in" : "not-arrived"}`}>
                  <button className={`checkin-btn ${g.checked_in ? "in" : "out"}`} onClick={() => toggleCheckIn(g)}>
                    {g.checked_in ? <Icon.Check /> : <Icon.Plus />}
                  </button>
                  <div className="guest-info">
                    <div className="guest-name">
                      {g.name}
                      {g.is_vip && <svg className="vip-star" viewBox="0 0 24 24" fill="currentColor"><polygon points="12,2 15.09,8.26 22,9.27 17,14.14 18.18,21.02 12,17.77 5.82,21.02 7,14.14 2,9.27 8.91,8.26"/></svg>}
                    </div>
                    <div className="guest-meta">
                      <span className="table-badge">Table {g.table_number}</span>
                      {g.checked_in && g.checked_in_at && <span className="time-badge">✓ {formatTime(g.checked_in_at)}</span>}
                      {g.notes && role !== "helper" && <span>{g.notes}</span>}
                    </div>
                  </div>
                  {ANGBAO_ENABLED && (
                  <div className="angbao-area">
                    {/* Since #151 the received toggle is shown to BOTH roles —
                        it routes through the helper-callable
                        set_guest_angbao_received RPC. Amounts stay couple-only
                        (#92/#99): the helper's projection carries no
                        angbao_amount and the input never renders for them. */}
                    <button className={`angbao-toggle ${g.angbao_given ? "given" : "not-given"}`} onClick={() => setAngbao(g, !g.angbao_given)}>
                      🧧 {g.angbao_given ? "Gave" : "Pending"}
                    </button>
                    {role !== "helper" && (
                      <>
                        {g.angbao_given && (
                          <input
                            className="amount-input"
                            type="number"
                            placeholder="$0"
                            value={g.angbao_amount || ""}
                            onChange={(e) => updateAmount(g, e.target.value)}
                            onClick={(e) => e.stopPropagation()}
                            onFocus={() => (editingId.current = g.id)}
                            onBlur={() => { if (editingId.current === g.id) editingId.current = null; }}
                          />
                        )}
                      </>
                    )}
                    {g.draw_number ? <span className="draw-badge" title="Lucky-draw number">🎟 #{g.draw_number}</span> : null}
                  </div>
                  )}
                  {role !== "helper" && (
                    <div className="guest-actions">
                      <button className="icon-btn" onClick={() => { setEditGuest(g); setForm({ name: g.name, table_number: g.table_number, notes: g.notes || "", party: g.party || "", is_vip: g.is_vip || false }); setModal("edit"); }}>
                        <Icon.Edit />
                      </button>
                      <button className="icon-btn danger" onClick={() => { askDelete([g]); }}><Icon.Trash /></button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : view === "tables" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
              {/* Floorplan snapshots (#162): read-only for BOTH roles on D-Day —
                  the couple manages them in Planning → Seating. */}
              <FloorplanPanel
                floorplans={wedding?.floorplans || []}
                isReadOnly
                onSave={saveFloorplans}
                showToast={showToast}
              />
              <div className="tables-grid">
              {Object.keys(tables).sort((a,b) => Number(a)-Number(b)).map((tNum) => {
                const tGuests = tables[tNum];
                const tArrived = tGuests.filter((g) => g.checked_in).length;
                return (
                  <div key={tNum} className="table-card" style={{
                    background: tableSide[tNum] === "bride" ? "#fff0f5" : tableSide[tNum] === "groom" ? "#f0f5ff" : "white",
                    borderColor: tableSide[tNum] === "bride" ? "rgba(255,182,193,0.6)" : tableSide[tNum] === "groom" ? "rgba(173,198,255,0.6)" : "rgba(201,168,76,0.15)",
                  }}>
                    <div className="table-header">
                      <div style={{display:"flex", alignItems:"center", gap:"8px"}}>
                        <div className="table-title">Table {tNum}</div>
                        {tableSide[tNum] === "bride" && <span style={{fontSize:"10px", background:"rgba(255,182,193,0.4)", color:"#c2185b", padding:"2px 8px", borderRadius:"20px", fontWeight:500, letterSpacing:"0.05em"}}>💐 Bride</span>}
                        {tableSide[tNum] === "groom" && <span style={{fontSize:"10px", background:"rgba(173,198,255,0.4)", color:"#1565c0", padding:"2px 8px", borderRadius:"20px", fontWeight:500, letterSpacing:"0.05em"}}>🤵 Groom</span>}
                      </div>
                      <div className="table-count">{tArrived}/{tGuests.length} arrived</div>
                    </div>
                    <div className="table-progress">
                      <div className="table-progress-bar" style={{width: `${tGuests.length ? (tArrived/tGuests.length)*100 : 0}%`}} />
                    </div>
                    <div className="table-guests">
                      {tGuests.map((g) => (
                        <div key={g.id} className="table-guest-row" style={{position:"relative"}}>
                          <div className="status-dot" style={{background: g.checked_in ? "var(--green)" : "rgba(201,168,76,0.3)"}} />
                          <button
                            className="table-guest-name-btn"
                            onClick={() => setActivePopup(activePopup === g.id ? null : g.id)}
                          >
                            {g.name}
                          </button>
                          {ANGBAO_ENABLED && g.angbao_given && <span style={{fontSize:"14px"}}>🧧</span>}
                          {g.is_vip && <span style={{fontSize:"12px", color:"var(--gold)"}}>★</span>}
                          {activePopup === g.id && (
                            <div className="guest-quick-popup">
                              <div className="popup-name">{g.name}</div>
                              <div className="popup-row">
                                <span className="popup-label">Checked in</span>
                                <button
                                  className={`checkin-btn ${g.checked_in ? "in" : "out"}`}
                                  style={{width:"32px", height:"32px"}}
                                  onClick={(e) => { e.stopPropagation(); toggleCheckIn(g); }}
                                >
                                  {g.checked_in ? <Icon.Check /> : <Icon.Plus />}
                                </button>
                              </div>
                              {/* The received toggle is both-roles since #151
                                  (set_guest_angbao_received RPC); the amount
                                  row below stays couple-only (#92/#99). */}
                              {ANGBAO_ENABLED && (
                                <div className="popup-row">
                                  <span className="popup-label">Angbao</span>
                                  <button
                                    className={`angbao-toggle ${g.angbao_given ? "given" : "not-given"}`}
                                    onClick={(e) => { e.stopPropagation(); setAngbao(g, !g.angbao_given); }}
                                  >
                                    🧧 {g.angbao_given ? "Received" : "Pending"}
                                  </button>
                                </div>
                              )}
                              {ANGBAO_ENABLED && role !== "helper" && g.angbao_given && (
                                <div className="popup-row">
                                  <span className="popup-label">Amount ($)</span>
                                  <input
                                    className="popup-amount"
                                    type="number"
                                    placeholder="0"
                                    value={g.angbao_amount || ""}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => updateAmount(g, e.target.value)}
                                    onFocus={() => (editingId.current = g.id)}
                                    onBlur={() => { if (editingId.current === g.id) editingId.current = null; }}
                                  />
                                </div>
                              )}
                              {ANGBAO_ENABLED && g.draw_number ? (
                                <div className="popup-row">
                                  <span className="popup-label">Lucky draw</span>
                                  <span className="draw-badge">🎟 #{g.draw_number}</span>
                                </div>
                              ) : null}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
              {Object.keys(tables).length === 0 && (
                <div className="empty"><div className="empty-icon">🪑</div><div className="empty-text">No tables yet</div><div className="empty-sub">Add guests with table numbers</div></div>
              )}
              </div>
            </div>
          ) : view === "rsvp" ? (
            <RsvpTab
              guests={guests}
              wedding={wedding}
              onUpdate={updateGuest}
              onDelete={(g) => askDelete([g])}
              onBulkDelete={(list, onDone) => askDelete(list, onDone)}
              showToast={showToast}
              enableSmartRsvp={!!wedding?.enable_smart_rsvp}
              events={weddingEvents}
              eventRsvps={eventRsvps}
              primaryMealEventId={wedding?.primary_meal_event_id || null}
              onMarkInvitationsSent={role === "helper" ? undefined : markInvitationsSent}
              // The column arrives with migration 0012; until then there is nowhere to save it.
              invitationLogReady={isDemoMode || guests.length === 0 || "invitation_sent_at" in guests[0]}
              onSetEventResponse={setEventResponse}
              duplicates={duplicates}
              onMergeGuests={mergeGuests}
              onDismissDuplicate={dismissDuplicate}
            />
          ) : view === "seating" ? (
            <SeatingTab
              guests={guests}
              onUpdate={updateGuest}
              onResetSeating={resetSeating}
              showToast={showToast}
              floorplans={wedding?.floorplans || []}
              onSaveFloorplans={saveFloorplans}
            />
          ) : view === "wedding-page" ? (
            <WeddingPageTab wedding={wedding} onSave={saveWeddingPage} showToast={showToast} />
          ) : view === "wishes-wrapped" ? (
            /* Helpers pass the wishes projection (#149); the couple's own guest
               rows already carry rsvp_message. */
            <WishesWrappedTab guests={role === "helper" ? (wishesGuests || []) : guests} wedding={wedding} />
          ) : view === "photowall-live" && PHOTOWALL_ENABLED ? (
            <PhotowallSlideshowTab wedding={wedding} />
          ) : view === "budget" ? (
            <BudgetTab
              wedding={wedding}
              onSaveBudget={saveBudgetConfig}
              showToast={showToast}
              isCouple={role === "couple"}
            />
          ) : view === "checklist" ? (
            <ChecklistTab
              wedding={wedding}
              onSave={saveChecklistConfig}
              isCouple={role === "couple"}
            />
          ) : view === "photowall" && role === "couple" ? (
            <PhotowallTab showToast={showToast} />
          ) : view === "runsheet" ? (
            <RunsheetTab
              wedding={wedding}
              onSave={saveRunsheet}
              showToast={showToast}
              isReadOnly={role === "helper"}
            />
          ) : (
            /* SUBMISSIONS VIEW — guest-uploaded receipts awaiting confirmation */
            <div className="subs-list">
              {submissions.length === 0 ? (
                <div className="empty">
                  <div className="empty-icon">📨</div>
                  <div className="empty-text">No guest uploads yet</div>
                  <div className="empty-sub">Guests can optionally upload a receipt from the gift page. You can always confirm in person instead.</div>
                </div>
              ) : submissions.map((s) => (
                <div key={s.id} className={`sub-row is-${s.status}`}>
                  <div style={{ flex: 1 }}>
                    <div className="sub-name">{s.guest_name}</div>
                    <div className="sub-meta">{formatTime(s.created_at)}{s.status !== "pending" ? ` · ${s.status}` : ""}</div>
                  </div>
                  <div className="sub-claim">{s.claimed_amount ? `$${s.claimed_amount}` : "—"}</div>
                  <div className="sub-actions">
                    <button className="btn btn-outline btn-sm" onClick={() => viewReceipt(s)}>View receipt</button>
                    {s.status === "pending" ? (
                      <>
                        <button className="btn btn-gold btn-sm" onClick={() => openApprove(s)}>Approve</button>
                        <button className="btn btn-outline btn-sm" onClick={() => rejectSubmission(s)}>Reject</button>
                      </>
                    ) : (
                      <span className={`sub-status ${s.status}`}>{s.status}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          </Suspense>
        </div>

        {/* ANGBAO PROMPT — asked on every check-in while angbao is enabled, so
            the receptionist never forgets (#151). "Yes" marks received via the
            role-agnostic RPC (the guest is already checked in, so it just sets
            the flag + mints the draw number); "Not yet" simply closes. */}
        {angbaoPrompt && (
          <div className="modal-overlay" onClick={() => setAngbaoPrompt(null)}>
            <div className="modal" style={{ maxWidth: "360px" }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-title">🧧 Angbao received?</div>
              <p style={{ margin: "4px 0 12px", color: "var(--brown)" }}>
                Did <strong>{angbaoPrompt.name}</strong> hand over an angbao?
              </p>
              <div className="modal-actions">
                <button className="btn btn-outline" onClick={() => setAngbaoPrompt(null)}>Not yet</button>
                <button
                  className="btn btn-gold"
                  autoFocus
                  onClick={() => {
                    const g = guests.find((x) => x.id === angbaoPrompt.id) || angbaoPrompt;
                    setAngbaoPrompt(null);
                    setAngbao(g, true);
                  }}
                >
                  Yes, received
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ADD/EDIT MODAL */}
        {(modal === "add" || modal === "edit") && (
          <div className="modal-overlay" onClick={() => { setModal(null); setFormNameError(""); }}>
            <div className="modal" onClick={(e) => e.stopPropagation()}>
              <div className="modal-title">{modal === "edit" ? "Edit Guest" : "Add Guest"}</div>
              <div className="form-grid">
                <div className="form-row">
                  <div className="form-group" style={{flex:2}}>
                    <label className="form-label">Guest Name *</label>
                    <input className="form-input" placeholder="Full name" value={form.name} onChange={(e) => { setForm({...form, name: e.target.value}); setFormNameError(""); }} autoFocus />
                    {formNameError && <div style={{ color: "#c0392b", fontSize: 12, marginTop: 4 }}>{formNameError}</div>}
                  </div>
                  <div className="form-group">
                    <label className="form-label">Table No.</label>
                    <input className="form-input" type="text" placeholder="e.g. 1 or VIP 1" value={form.table_number} onChange={(e) => setForm({...form, table_number: e.target.value})} />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Notes (dietary, relationship…)</label>
                  <input className="form-input" placeholder="e.g. Vegetarian, Uncle of bride" value={form.notes} onChange={(e) => setForm({...form, notes: e.target.value})} />
                </div>
                <div className="form-group">
                  <label className="form-label">Side</label>
                  <select className="form-input" value={form.party} onChange={(e) => setForm({...form, party: e.target.value})}>
                    <option value="">— None —</option>
                    <option value="bride">💐 Bride</option>
                    <option value="groom">🤵 Groom</option>
                  </select>
                </div>
                <label className="checkbox-label">
                  <input type="checkbox" checked={form.is_vip} onChange={(e) => setForm({...form, is_vip: e.target.checked})} />
                  Mark as VIP guest ★
                </label>
              </div>
              <div className="modal-actions">
                <button className="btn btn-outline" onClick={() => { setModal(null); setFormNameError(""); }}>Cancel</button>
                <button className="btn btn-gold" onClick={saveGuest}>
                  {modal === "edit" ? "Save Changes" : "Add Guest"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* CSV UPLOAD MODAL */}
        {modal === "upload" && (
          <div className="modal-overlay" onClick={() => setModal(null)}>
            <div className="modal" onClick={(e) => e.stopPropagation()}>
              <div className="modal-title">Import Guest List</div>
              <div className="form-grid">
                <div className="form-group">
                  <label className="form-label">Upload CSV File</label>
                  <input
                    type="file" accept=".csv"
                    className="form-input"
                    onChange={(e) => {
                      const file = e.target.files[0];
                      if (file) { const r = new FileReader(); r.onload = (ev) => setCsvText(ev.target.result); r.readAsText(file); }
                    }}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Or Paste CSV Text</label>
                  <textarea
                    className="form-input" rows={6}
                    placeholder={"name,table,notes,vip\nTan Wei Ming,1,Best man,true\nLim Siew Yong,1,,false"}
                    value={csvText}
                    onChange={(e) => setCsvText(e.target.value)}
                    style={{resize:"vertical"}}
                  />
                </div>
                <div style={{fontSize:"12px", color:"var(--brown)", opacity:0.6, lineHeight:1.5}}>
                  Required column: <strong>name</strong>. Optional: <strong>table</strong> (or table_number), <strong>notes</strong>, <strong>vip</strong> (true/false), <strong>party</strong> (bride/groom).
                  {" "}Not sure of the format?{" "}
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    style={{marginTop:"6px"}}
                    onClick={() => download(guestImportTemplateCSV(), "guest-import-template.csv", "text/csv")}
                  >
                    <Icon.Download /> Download template
                  </button>
                </div>
              </div>
              <div className="modal-actions">
                <button className="btn btn-outline" onClick={() => { setModal(null); setCsvText(""); }}>Cancel</button>
                <button className="btn btn-gold" onClick={importCSV} disabled={!csvText.trim() || syncing}>
                  {syncing ? "Importing…" : `Import Guests`}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* WEDDING SETUP MODAL */}
        {setupOpen && (
          <div className="setup-modal-overlay" onClick={() => setSetupOpen(false)}>
            <div className="setup-modal" onClick={(e) => e.stopPropagation()}>
              <div className="setup-modal-hd">
                <div className="setup-modal-hd-title">
                  {wedding === null ? "👋 Set up your wedding" : "Wedding Setup"}
                </div>
                <button className="setup-modal-close" onClick={() => setSetupOpen(false)}>
                  <Icon.X />
                </button>
              </div>
              <Suspense fallback={TAB_FALLBACK}>
                <WeddingSetupTab
                  wedding={wedding}
                  events={weddingEvents}
                  onSaveEvents={saveEvents}
                  onSave={async (form) => { const ok = await saveWedding(form); if (ok) setSetupOpen(false); }}
                  showToast={showToast}
                />
              </Suspense>
            </div>
          </div>
        )}

        {/* APPROVE SUBMISSION MODAL */}
        {modal === "approve" && approveSub && (
          <div className="modal-overlay" onClick={() => { setModal(null); setApproveSub(null); }}>
            <div className="modal" onClick={(e) => e.stopPropagation()}>
              <div className="modal-title">Confirm Ang-Bao</div>
              <div className="approve-claim">
                <div><strong>{approveSub.guest_name}</strong> uploaded a receipt</div>
                <div style={{ fontSize: "13px", color: "var(--brown)", opacity: 0.7, marginTop: "4px" }}>
                  Claimed amount: {approveSub.claimed_amount ? `$${approveSub.claimed_amount}` : "not stated"}
                </div>
                <button className="btn btn-outline btn-sm" style={{ marginTop: "8px" }} onClick={() => viewReceipt(approveSub)}>View receipt</button>
              </div>
              <div className="form-grid">
                <div className="form-group">
                  <label className="form-label">Confirmed amount ($)</label>
                  <input className="form-input" type="number" placeholder="0" value={approveAmount} onChange={(e) => setApproveAmount(e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">Match to a guest on the list</label>
                  <input className="form-input" placeholder="Search guests…" value={approveSearch} onChange={(e) => setApproveSearch(e.target.value)} />
                  <div className="guest-pick-list" style={{ marginTop: "8px" }}>
                    {guests
                      .filter((g) => g.name.toLowerCase().includes(approveSearch.toLowerCase()))
                      .slice(0, 30)
                      .map((g) => (
                        <button key={g.id} className="guest-pick" onClick={() => finalizeApproval(approveSub, g, approveAmount)}>
                          {g.name} <span style={{ opacity: 0.55, fontSize: "12px" }}>· Table {g.table_number}{g.angbao_given ? " · already gave" : ""}</span>
                        </button>
                      ))}
                  </div>
                </div>
              </div>
              <div className="modal-actions">
                <button className="btn btn-outline" onClick={() => { setModal(null); setApproveSub(null); }}>Cancel</button>
                <button className="btn btn-gold" onClick={approveAsNewGuest}>+ Add as new guest</button>
              </div>
            </div>
          </div>
        )}

        {/* DELETE GUEST CONFIRMATION */}
        {modal === "delete-confirm" && pendingDeletes.length > 0 && (
          <div className="modal-overlay" onClick={closeDeleteModal}>
            <div className="modal" onClick={(e) => e.stopPropagation()}>
              <div className="modal-title">
                {pendingDeletes.length === 1 ? "Delete Guest" : `Delete ${pendingDeletes.length} Guests`}
              </div>
              <p style={{ fontSize: 14, color: "var(--charcoal)", lineHeight: 1.6, marginBottom: 16 }}>
                {pendingDeletes.length === 1 ? (
                  <>Permanently delete <strong>{pendingDeletes[0].name}</strong>? This removes them from all records and cannot be undone.</>
                ) : (
                  <>Permanently delete <strong>{pendingDeletes.length} guests</strong>? This removes them from all records and cannot be undone.</>
                )}
              </p>
              {pendingDeletes.length > 1 && (
                <div
                  style={{
                    fontSize: 13, color: "var(--brown)", lineHeight: 1.6, marginBottom: 16,
                    maxHeight: 140, overflowY: "auto", background: "var(--warm-white)",
                    border: "1px solid rgba(201,168,76,0.2)", borderRadius: 8, padding: "10px 14px",
                  }}
                >
                  {pendingDeletes.map((g) => g.name).join(", ")}
                </div>
              )}
              {deleteTotalRows > pendingDeletes.length && (
                <p style={{ fontSize: 13, color: "#c0392b", lineHeight: 1.6, marginBottom: 16 }}>
                  Plus-ones registered by these guests go too — {deleteTotalRows} rows in total.
                  Undo restores the guests you picked, not their plus-ones.
                </p>
              )}
              {deleteNeedsTyping && (
                <div className="form-group" style={{ marginBottom: 16 }}>
                  <label className="form-label">Type DELETE to confirm</label>
                  <input
                    className="form-input"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="DELETE"
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !deleteBlocked) confirmDelete();
                    }}
                  />
                </div>
              )}
              <label className="checkbox-label" style={{ fontSize: 12, opacity: 0.6, marginBottom: 4 }}>
                <input
                  type="checkbox"
                  checked={safeDeleteEnabled}
                  // Bulk deletes force the typed confirmation, so the toggle is
                  // inert there — disable it rather than let it lie.
                  disabled={pendingDeletes.length > 1}
                  onChange={(e) => {
                    setSafeDeleteEnabled(e.target.checked);
                    localStorage.setItem("safeDelete", e.target.checked ? "true" : "false");
                    if (!e.target.checked) setDeleteConfirmText("");
                  }}
                />
                Require typing DELETE
                {pendingDeletes.length > 1 && " (always on for multiple guests)"}
              </label>
              <div className="modal-actions">
                <button className="btn btn-outline" onClick={closeDeleteModal}>Cancel</button>
                <button
                  className="btn"
                  style={{
                    background: "#c0392b", color: "white",
                    opacity: deleteBlocked ? 0.4 : 1,
                    cursor: deleteBlocked ? "not-allowed" : "pointer",
                  }}
                  disabled={deleteBlocked}
                  onClick={confirmDelete}
                >
                  {pendingDeletes.length === 1 ? "Delete" : `Delete ${pendingDeletes.length}`}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TOAST */}
        {toast && (
          <div className="toast">
            <span>{toast.message}</span>
            {toast.onUndo && <button className="toast-undo" onClick={toast.onUndo}>Undo</button>}
          </div>
        )}
      </div>
    </>
  );
}