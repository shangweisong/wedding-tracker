import { useState, useEffect, useCallback, useRef, lazy, Suspense } from "react";
import { sb, isDemoMode, HELPER_EMAIL } from "../lib/supabase.js";
import { setupSteps } from "../lib/setupSteps.js";
import { cleanName, cleanAmount } from "../lib/validation.js";
import { toCSV } from "../lib/csv.js";
import { HOME, helperView, parseViewHash, viewHash } from "../lib/adminView.js";
import { coupleName } from "../lib/coupleName.js";
import { trapTab } from "../lib/trapTab.js";
import { guestMatchesSearch } from "../lib/guestSearch.js";
import { resolveDeletion } from "../lib/guestSelection.js";
import { Camera, ListBullets, ListChecks, Sparkle, Wallet } from "@phosphor-icons/react";
import { usePhone } from "../lib/usePhone.js";
import { Icon } from "../shared/icons.jsx";
import MoreMenu from "../shared/MoreMenu.jsx";
import { useAuthSession } from "./hooks/useAuthSession.js";
import { useWeddingConfig } from "./hooks/useWeddingConfig.js";
import { useUnsavedGuard } from "./hooks/useUnsavedGuard.js";
import { useGuests } from "./hooks/useGuests.js";
import SetupStepsPanel from "./SetupStepsPanel.jsx";
import AdminLockScreen from "./AdminLockScreen.jsx";
import { DdayGuestsView, DdayTablesView, SubmissionsView } from "./DdayCheckinView.jsx";
import {
  AngbaoPromptModal,
  GuestFormModal,
  CsvUploadModal,
  ApproveSubmissionModal,
  DeleteConfirmModal,
} from "./AdminModals.jsx";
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

const TAB_FALLBACK = (
  <div className="empty">
    <div className="empty-text">Loading…</div>
  </div>
);

// ─── FEATURE TOGGLES ──────────────────────────────────────────────────────────
const ANGBAO_ENABLED = import.meta.env.VITE_ENABLE_ANGBAO !== "false";
const PHOTOWALL_ENABLED = import.meta.env.VITE_ENABLE_PHOTOWALL !== "false";

// What a phone keeps in view: the first three of these that the person has.
const PHONE_TABS = {
  planning: ["rsvp", "seating", "checklist", "runsheet"],
  dday: ["guests", "tables", "runsheet"],
};

const UNAVAILABLE_VIEWS = [
  ...(!ANGBAO_ENABLED || isDemoMode ? ["submissions"] : []),
  ...(PHOTOWALL_ENABLED ? [] : ["photowall-live"]),
];

const EMPTY_GUEST_FORM = { name: "", table_number: "", notes: "", party: "", is_vip: false };

// ─── MAIN APP ─────────────────────────────────────────────────────────────────
export default function WeddingTracker() {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [at, setAt] = useState(() => parseViewHash(window.location.hash, UNAVAILABLE_VIEWS));
  const { mode, view } = at; // mode: "planning" | "dday"
  const [managing, setManaging] = useState(false); // D-Day: guest list editing shown
  const [modal, setModal] = useState(null); // 'add' | 'edit' | 'upload' | 'approve' | 'delete-confirm'
  const [editGuest, setEditGuest] = useState(null);
  const [formNameError, setFormNameError] = useState("");
  const [toast, setToast] = useState(null);
  const [form, setForm] = useState(EMPTY_GUEST_FORM);
  const [csvText, setCsvText] = useState("");
  const [activePopup, setActivePopup] = useState(null); // guest id
  const [angbaoPrompt, setAngbaoPrompt] = useState(null);
  const [wishesGuests, setWishesGuests] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [approveSub, setApproveSub] = useState(null);
  const [approveSearch, setApproveSearch] = useState("");
  const [approveAmount, setApproveAmount] = useState("");
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupBannerOpen, setSetupBannerOpen] = useState(false);
  const [pendingDeletes, setPendingDeletes] = useState([]);
  const [onDeleteConfirmed, setOnDeleteConfirmed] = useState(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [safeDeleteEnabled, setSafeDeleteEnabled] = useState(
    () => localStorage.getItem("safeDelete") !== "false"
  );

  const toastTimer = useRef(null);
  const clearToast = useCallback(() => {
    clearTimeout(toastTimer.current);
    setToast(null);
  }, []);
  const showToast = useCallback((message, onUndo = null) => {
    clearTimeout(toastTimer.current);
    setToast({ message, onUndo });
    toastTimer.current = setTimeout(() => setToast(null), onUndo ? 5000 : 2500);
  }, []);

  const { reportUnsaved, canLeave } = useUnsavedGuard();
  const openView = (next) => { if (next === view || canLeave("page")) setAt({ mode, view: next }); };
  const closeSetup = () => { if (canLeave("setup")) setSetupOpen(false); };

  const auth = useAuthSession({
    onHelperLanding: () => {
      // Helpers land on the D-Day guest list, not the couple's planning view.
      setAt(helperView);
    },
  });

  const config = useWeddingConfig({
    unlocked: auth.unlocked,
    role: auth.role,
    showToast,
  });

  const guestStore = useGuests({
    unlocked: auth.unlocked,
    role: auth.role,
    wedding: config.wedding,
    weddingEvents: config.weddingEvents,
    eventRsvps: config.eventRsvps,
    setEventRsvps: config.setEventRsvps,
    loadEventRsvps: config.loadEventRsvps,
    loadDuplicates: config.loadDuplicates,
    showToast,
    clearToast,
    onAngbaoPrompt: setAngbaoPrompt,
    angbaoEnabled: ANGBAO_ENABLED,
  });

  useEffect(() => {
    if (!setupOpen) return;
    const onKey = (e) => { if (e.key === "Escape" && canLeave("setup")) setSetupOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [setupOpen, canLeave]);

  const { unlocked, role } = auth;
  const { wedding, weddingEvents, eventRsvps, duplicates } = config;
  const { guests, loading, guestLoadError, syncing, syncFail } = guestStore;

  const handleSignOut = () => {
    if (!canLeave("page")) return;
    auth.signOut(() => {
      setAt(HOME);
      setManaging(false);
      guestStore.resetGuestState();
      config.resetConfigSessionData();
      setWishesGuests(null);
      setSubmissions([]);
    });
  };

  useEffect(() => {
    document.addEventListener("keydown", trapTab);
    return () => document.removeEventListener("keydown", trapTab);
  }, []);

  // Close table quick popup when clicking outside.
  useEffect(() => {
    const handler = (e) => { if (!e.target.closest(".table-guest-row")) setActivePopup(null); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // Keep the open tab in the address, and in sight among the tabs.
  const isPhone = usePhone();
  const tabsRef = useRef(null);
  useEffect(() => {
    if (!unlocked) return;
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search + viewHash({ mode, view }));
    const tabs = tabsRef.current;
    const active = tabs?.querySelector(".view-tab.active");
    if (active) tabs.scrollLeft = active.offsetLeft - (tabs.clientWidth - active.offsetWidth) / 2;
  }, [unlocked, mode, view]);

  // Helpers can't read the guests table, so their wishes are loaded on opening the tab.
  useEffect(() => {
    if (!unlocked || isDemoMode || role !== "helper" || view !== "wishes-wrapped") return;
    sb.getWishesGuests().then(setWishesGuests).catch(() => showToast("Could not load wishes — check connection"));
  }, [unlocked, role, view, showToast]);

  // Auto-open setup modal on first launch (no wedding row yet).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (wedding === null) setSetupOpen(true);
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

  const switchMode = (newMode) => {
    if (newMode === mode || !canLeave("page")) return;
    setAt(newMode === "planning" ? HOME : { mode: "dday", view: "guests" });
  };

  // ── Guest-upload review (Submissions tab) ───────────────────────────────────
  const openApprove = (sub) => {
    setApproveSub(sub);
    setApproveSearch("");
    setApproveAmount(sub.claimed_amount ? String(sub.claimed_amount) : "");
    setModal("approve");
  };

  const finalizeApproval = async (sub, guest, amount) => {
    const val = cleanAmount(amount);
    const updated = { ...guest, angbao_given: true, angbao_amount: val };
    const ok = await guestStore.persist(guest.id, { angbao_given: true, angbao_amount: val }, updated);
    if (!ok) return;
    const n = await guestStore.mintDraw(updated);
    try { await sb.update("submissions", sub.id, { status: "approved", matched_guest_id: guest.id }); }
    catch { syncFail("Submission status not saved — check connection"); }
    setSubmissions((s) => s.map((x) => (x.id === sub.id ? { ...x, status: "approved", matched_guest_id: guest.id } : x)));
    setModal(null);
    setApproveSub(null);
    showToast(n ? `🧧 ${guest.name} approved · Draw #${n}` : `🧧 ${guest.name} approved`);
  };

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
      if (guest) guestStore.setGuests((g) => [...g, guest]);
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

  // ── Guest form & delete modal orchestration ─────────────────────────────────
  const handleSaveGuest = async () => {
    if (!cleanName(form.name)) { setFormNameError("Please enter a guest name"); return; }
    setFormNameError("");
    const ok = await guestStore.saveGuest(form, editGuest);
    if (ok) {
      setModal(null);
      setEditGuest(null);
      setForm(EMPTY_GUEST_FORM);
    }
  };

  const handleImportCSV = async () => {
    const ok = await guestStore.importCSV(csvText);
    if (ok) {
      setModal(null);
      setCsvText("");
    }
  };

  const askDelete = (list, onDone) => {
    setPendingDeletes(list);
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
    setActivePopup(null);
    guestStore.deleteGuests(pendingDeletes);
    if (onDeleteConfirmed) onDeleteConfirmed();
    closeDeleteModal();
  };

  const deleteNeedsTyping = safeDeleteEnabled || pendingDeletes.length > 1;
  const deleteBlocked = deleteNeedsTyping && deleteConfirmText !== "DELETE";
  const deleteTotalRows = pendingDeletes.length
    ? resolveDeletion(new Set(pendingDeletes.map((g) => g.id)), guests).removedIds.length
    : 0;

  // ── Export / Backup helpers ─────────────────────────────────────────────────
  const download = (content, filename, type) => {
    const blob = new Blob([content], { type });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const exportCSV = () => {
    const prefix = coupleName(wedding, { sep: "-", fallback: "wedding" })
      .toLowerCase().replace(/\s+/g, "-");
    download(toCSV(guests), `${prefix}-attendance.csv`, "text/csv");
  };

  const backupJSON = () => {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    download(JSON.stringify(guests, null, 2), `wedding-backup-${stamp}.json`, "application/json");
    showToast(`Backed up ${guests.length} guests`);
  };

  // ── Derived view data ───────────────────────────────────────────────────────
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

  const primaryGuests = guests.filter((g) => !g.primary_guest_id);
  const total = primaryGuests.length;
  // D-Day lists only guests who are coming, so its counts do too.
  const expected = guests.filter((g) => g.rsvp_status === "confirmed");
  const arrived = expected.filter((g) => g.checked_in).length;
  const gaveCount = expected.filter((g) => g.angbao_given).length;
  const angbaoTotal = primaryGuests.filter((g) => g.angbao_given).reduce((s, g) => s + (g.angbao_amount || 0), 0);
  const angbaoCount = primaryGuests.filter((g) => g.angbao_given).length;
  const pendingSubs = submissions.filter((s) => s.status === "pending").length;
  const rsvpConfirmed = primaryGuests.filter((g) => g.rsvp_status === "confirmed").length;
  const rsvpPending = primaryGuests.filter((g) => g.rsvp_status === "pending").length;
  const rsvpHeadcount = expected.length;

  const tables = {};
  filtered.forEach((g) => {
    if (!g.table_number) return;
    if (!tables[g.table_number]) tables[g.table_number] = [];
    tables[g.table_number].push(g);
  });

  const tableSide = {};
  Object.keys(tables).forEach((tNum) => {
    const sideGuest = tables[tNum].find((g) => g.party === "bride" || g.party === "groom");
    tableSide[tNum] = sideGuest ? sideGuest.party : null;
  });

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
      <AdminLockScreen
        selectedRole={auth.selectedRole}
        onSelectRole={auth.setSelectedRole}
        onResetRole={auth.resetRoleSelection}
        accessCode={auth.accessCode}
        onAccessCodeChange={(v) => { auth.setAccessCode(v); auth.setPinError(""); }}
        pinError={auth.pinError}
        unlocking={auth.unlocking}
        pinLocked={auth.pinLocked}
        onUnlock={auth.unlock}
        angbaoEnabled={ANGBAO_ENABLED}
      />
    );
  }

  const couple = role === "couple";
  const tabs = (mode === "planning"
    ? [
        { key: "rsvp", label: "RSVP", icon: <Icon.Mail /> },
        { key: "seating", label: "Seating Plan", icon: <Icon.Users /> },
        { key: "wedding-page", label: "Wedding Page", icon: <Icon.Star /> },
        { key: "wishes-wrapped", label: "Wishes Wrapped", icon: <Sparkle /> },
        couple && { key: "budget", label: "Budget", icon: <Wallet /> },
        couple && { key: "checklist", label: "Checklist", icon: <ListChecks /> },
        couple && { key: "photowall", label: "Photowall", icon: <Camera /> },
        { key: "runsheet", label: "Runsheet", icon: <ListBullets /> },
      ]
    : [
        { key: "guests", label: "Guest List", icon: <Icon.Check /> },
        { key: "tables", label: "Tables", icon: <Icon.Table /> },
        ANGBAO_ENABLED && !isDemoMode && role !== "helper"
          && { key: "submissions", label: "Submissions", icon: <Icon.Upload />, badge: pendingSubs },
        { key: "runsheet", label: "Runsheet", icon: <ListBullets /> },
        PHOTOWALL_ENABLED && { key: "photowall-live", label: "Photowall", icon: <Camera /> },
        { key: "wishes-wrapped", label: "Wishes", icon: <Sparkle /> },
      ]).filter(Boolean);
  // A phone fits three tabs and More; the rest go under it.
  const inView = PHONE_TABS[mode].map((key) => tabs.find((t) => t.key === key)).filter(Boolean).slice(0, 3);
  const underMore = tabs.filter((t) => !inView.includes(t));
  const openUnderMore = underMore.find((t) => t.key === view);
  const underMoreBadge = underMore.reduce((n, t) => n + (t.badge || 0), 0);

  const onGuestScreen = mode === "dday" && (view === "guests" || view === "tables");
  const openAddGuest = () => { setEditGuest(null); setForm(EMPTY_GUEST_FORM); setModal("add"); };
  const phoneActions = [
    { key: "refresh", label: "Refresh", icon: <Icon.Refresh />, onSelect: guestStore.loadGuests },
    ...(role === "helper" ? [] : [
      view === "guests" && { key: "add", label: "Add guest", icon: <Icon.Plus />, onSelect: openAddGuest },
      view === "guests" && {
        key: "manage", label: managing ? "Stop editing the list" : "Edit or remove guests", icon: <Icon.Edit />,
        onSelect: () => setManaging(!managing),
      },
      view === "guests" && { key: "import", label: "Import CSV", icon: <Icon.Upload />, onSelect: () => setModal("upload") },
      { key: "export", label: "Export CSV", icon: <Icon.Download />, onSelect: exportCSV },
      { key: "backup", label: "Backup", icon: <Icon.Download />, onSelect: backupJSON },
    ]),
  ];

  return (
    <div className="app">
      {/* HEADER */}
      <header className="header">
        <div className="header-left">
          <h1 className="header-title">
            {wedding === undefined
              ? "♡ —"
              : `♡ ${coupleName(wedding, {
                  fallback: mode === "planning" ? "Wedding Planner" : "Wedding Day",
                })}`}
          </h1>
          <div className="header-subtitle">
            {mode === "planning" ? "RSVP & Seating Plan" : "Guest Attendance Tracker"}
          </div>
        </div>
        <div className="header-stats">
          {isDemoMode && <span className="demo-badge">Demo Mode</span>}
          {daysUntilWedding !== null && (
            <div className={`stat-pill${mode === "dday" ? " stat-pill-wide" : ""}`} style={daysUntilWedding === 0 ? { borderColor: "var(--gold)", background: "rgba(201,168,76,0.15)" } : {}}>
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
              <div className="stat-pill stat-pill-wide">
                <span className="num">{rsvpConfirmed}/{total}</span>
                <span className="lbl">Confirmed</span>
              </div>
              <div className="stat-pill stat-pill-wide">
                <span className="num">{rsvpHeadcount}</span>
                <span className="lbl">Headcount</span>
              </div>
              <div className="stat-pill stat-pill-wide">
                <span className="num">{rsvpPending}</span>
                <span className="lbl">Pending</span>
              </div>
            </>
          ) : (
            <>
              <div className="stat-pill">
                <span className="num">{arrived}/{expected.length}</span>
                <span className="lbl">Arrived</span>
              </div>
              <div className="stat-pill stat-pill-wide">
                <span className="num">{expected.length > 0 ? Math.round((arrived / expected.length) * 100) : 0}%</span>
                <span className="lbl">Attendance</span>
              </div>
              {ANGBAO_ENABLED && role !== "helper" && (
                <div className="stat-pill stat-pill-angbao">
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
                <span className="mode-emoji">📋 </span>Planning
              </button>
              <button className={`mode-btn ${mode === "dday" ? "active" : ""}`} onClick={() => switchMode("dday")}>
                <span className="mode-emoji">💒 </span>D-Day
              </button>
            </div>
          )}
          {!isDemoMode && (
            <button className="gear-btn" onClick={handleSignOut} title="Sign out" aria-label="Sign out">
              <Icon.LogOut />
            </button>
          )}
        </div>
      </header>

      {/* VIEW TABS */}
      <div className="view-tabs" ref={tabsRef}>
        {(isPhone ? inView : tabs).map(({ key, label, icon, badge }) => (
          <button key={key} className={`view-tab ${view === key ? "active" : ""}`} onClick={() => openView(key)}>
            {icon} {label}
            {badge > 0 && <span className="sub-pill">{badge}</span>}
          </button>
        ))}
        {isPhone && underMore.length > 0 && (
          <MoreMenu
            className={`view-tab ${openUnderMore ? "active" : ""}`}
            items={underMore.map(({ key, label, icon, badge }) => ({
              key, icon, label: badge > 0 ? `${label} (${badge})` : label, active: view === key, onSelect: () => openView(key),
            }))}
          >
            {openUnderMore ? openUnderMore.label : "More"}
            {underMoreBadge > 0 && <span className="sub-pill">{underMoreBadge}</span>}
            <span aria-hidden="true">▾</span>
          </MoreMenu>
        )}
      </div>

      {/* TOOLBAR */}
      <div className={`toolbar ${onGuestScreen ? "toolbar-sticky" : ""}`}>
        {onGuestScreen && (
          <>
            <div className="search-wrap">
              <Icon.Search />
              <input className="search-input" type="search" aria-label="Search guests" placeholder={isPhone ? "Name, table or #draw" : "Search name, table, or #draw-number…"} value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            {isPhone && managing && view === "guests" && (
              <button className="btn btn-gold" onClick={() => setManaging(false)}>Done</button>
            )}
            {isPhone && <MoreMenu label="More actions" className="btn btn-outline toolbar-more" items={phoneActions} />}
            <div className="filter-tabs">
              {[
                ["all", "All", expected.length],
                ["arrived", "Arrived", arrived],
                ["pending", "Not arrived", expected.length - arrived],
                ...(ANGBAO_ENABLED ? [["angbao", "🧧 Gave", gaveCount]] : []),
              ].map(([k, l, count]) => (
                <button key={k} aria-pressed={filter === k} className={`filter-tab ${filter === k ? "active" : ""}`} onClick={() => setFilter(k)}>
                  {l} <span className="filter-tab-count">({count})</span>
                </button>
              ))}
            </div>
          </>
        )}
        {((mode === "planning" && view === "rsvp") || (managing && !isPhone && mode === "dday" && view === "guests")) && role !== "helper" && (
          <>
            <button className="btn btn-outline" onClick={() => setModal("upload")}>
              <Icon.Upload /> Import CSV
            </button>
            <button className="btn btn-gold" onClick={openAddGuest}>
              <Icon.Plus /> Add Guest
            </button>
          </>
        )}
        {mode === "dday" && view !== "photowall-live" && view !== "wishes-wrapped" && !(isPhone && (onGuestScreen || view === "runsheet")) && (
          <>
            {role !== "helper" && view === "guests" && (
              <button className="btn btn-outline btn-sm" aria-expanded={managing} onClick={() => setManaging(!managing)}>
                {managing ? "Done" : "Manage guests"}
              </button>
            )}
            {role !== "helper" && (managing || view !== "guests") && (
              <>
                <button className="btn btn-outline btn-sm" onClick={exportCSV} title="Export CSV" aria-label="Export CSV"><Icon.Download /></button>
                <button className="btn btn-outline btn-sm" onClick={backupJSON} title="Backup (JSON)">Backup</button>
              </>
            )}
            <button className="btn btn-outline btn-sm" onClick={guestStore.loadGuests} title="Refresh" aria-label="Refresh"><Icon.Refresh /></button>
          </>
        )}
      </div>

      {/* CONTENT */}
      <main className="content">
        <Suspense fallback={TAB_FALLBACK}>
          {isDemoMode && (
            <div className={`setup-panel${setupBannerOpen ? "" : " is-collapsed"}`}>
              <div className="setup-panel-head">
                <div className="setup-title">🔧 Connect to Supabase for multi-device sync</div>
                <button
                  type="button"
                  className="setup-toggle-btn"
                  aria-expanded={setupBannerOpen}
                  onClick={() => setSetupBannerOpen((v) => !v)}
                >
                  {setupBannerOpen ? "Hide setup steps" : "Show setup steps"}
                </button>
              </div>
              {setupBannerOpen && (
                <>
                  <p className="setup-desc">Currently in demo mode. Follow these steps to enable real-time multi-device tracking:</p>
                  <div className="setup-steps">
                    <div className="setup-step"><div className="step-num">1</div><div className="step-text">Go to <strong style={{ color: "var(--gold-light)" }}>supabase.com</strong> → create a free project</div></div>
                    <div className="setup-step"><div className="step-num">2</div><div className="step-text">In the SQL Editor, paste and run all of <code>supabase/setup.sql</code> from this project</div></div>
                    <div className="setup-step"><div className="step-num">3</div><div className="step-text">Create the couple and bridal team accounts, and turn off public sign-ups (step 1b of <code>docs/USER_GUIDE.md</code>)</div></div>
                    <div className="setup-step"><div className="step-num">4</div><div className="step-text">Copy your <strong style={{ color: "var(--gold-light)" }}>Project URL</strong> and <strong style={{ color: "var(--gold-light)" }}>anon key</strong> from Settings → API, and set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in your <code>.env</code> file</div></div>
                  </div>
                </>
              )}
            </div>
          )}

          {!isDemoMode && role === "couple" && (
            <SetupStepsPanel
              steps={setupSteps({ wedding, loadError: config.weddingLoadError, helperExists: config.helperExists, helperEmail: HELPER_EMAIL })}
              onAddDetails={() => setSetupOpen(true)}
              onRecheck={() => { config.recheckSetup(); guestStore.loadGuests(); }}
            />
          )}

          {loading ? (
            <div className="empty"><div className="empty-icon">⏳</div><div className="empty-text">Loading guests…</div></div>
          ) : guestLoadError && guests.length === 0 && view !== "wedding-page" && view !== "wishes-wrapped" && view !== "photowall-live" && view !== "budget" && view !== "submissions" ? (
            <div className="empty">
              <div className="empty-icon">⚠️</div>
              <div className="empty-text">Could not load guests</div>
              <div className="empty-sub">Check your connection, then <button className="btn btn-outline btn-sm" style={{ marginLeft: 8 }} onClick={guestStore.loadGuests}>Retry</button></div>
            </div>
          ) : view === "guests" ? (
            <DdayGuestsView
              managing={managing}
              filtered={filtered}
              role={role}
              angbaoEnabled={ANGBAO_ENABLED}
              onToggleCheckIn={guestStore.toggleCheckIn}
              onSetAngbao={guestStore.setAngbao}
              onUpdateAmount={guestStore.updateAmount}
              onStartEditAmount={guestStore.startEditAmount}
              onEndEditAmount={guestStore.endEditAmount}
              onEditGuest={(g) => {
                setEditGuest(g);
                setForm({ name: g.name, table_number: g.table_number, notes: g.notes || "", party: g.party || "", is_vip: g.is_vip || false });
                setModal("edit");
              }}
              onDeleteGuest={(g) => askDelete([g])}
            />
          ) : view === "tables" ? (
            <DdayTablesView
              tables={tables}
              tableSide={tableSide}
              floorplans={wedding?.floorplans || []}
              onSaveFloorplans={config.saveFloorplans}
              showToast={showToast}
              activePopup={activePopup}
              onTogglePopup={(id) => setActivePopup((cur) => (cur === id ? null : id))}
              role={role}
              angbaoEnabled={ANGBAO_ENABLED}
              onToggleCheckIn={guestStore.toggleCheckIn}
              onSetAngbao={guestStore.setAngbao}
              onUpdateAmount={guestStore.updateAmount}
              onStartEditAmount={guestStore.startEditAmount}
              onEndEditAmount={guestStore.endEditAmount}
            />
          ) : view === "rsvp" ? (
            <RsvpTab
              guests={guests}
              wedding={wedding}
              onUpdate={guestStore.updateGuest}
              onDelete={(g) => askDelete([g])}
              onBulkDelete={(list, onDone) => askDelete(list, onDone)}
              showToast={showToast}
              enableSmartRsvp={!!wedding?.enable_smart_rsvp}
              events={weddingEvents}
              eventRsvps={eventRsvps}
              primaryMealEventId={wedding?.primary_meal_event_id || null}
              onMarkInvitationsSent={role === "helper" ? undefined : guestStore.markInvitationsSent}
              invitationLogReady={isDemoMode || guests.length === 0 || "invitation_sent_at" in guests[0]}
              onSetEventResponse={guestStore.setEventResponse}
              duplicates={duplicates}
              onMergeGuests={guestStore.mergeGuests}
              onDismissDuplicate={config.dismissDuplicate}
              onSaveContentTranslations={role === "helper" ? undefined : config.saveContentTranslations}
            />
          ) : view === "seating" ? (
            <SeatingTab
              guests={guests}
              onUpdate={guestStore.updateGuest}
              onResetSeating={guestStore.resetSeating}
              showToast={showToast}
              floorplans={wedding?.floorplans || []}
              onSaveFloorplans={config.saveFloorplans}
            />
          ) : view === "wedding-page" ? (
            <WeddingPageTab wedding={wedding} onSave={config.saveWeddingPage} onUnsavedChange={reportUnsaved} showToast={showToast} />
          ) : view === "wishes-wrapped" ? (
            <WishesWrappedTab guests={role === "helper" ? (wishesGuests || []) : guests} wedding={wedding} />
          ) : view === "photowall-live" && PHOTOWALL_ENABLED ? (
            <PhotowallSlideshowTab wedding={wedding} />
          ) : view === "budget" ? (
            <BudgetTab
              wedding={wedding}
              onSaveBudget={config.saveBudgetConfig}
              showToast={showToast}
              isCouple={role === "couple"}
            />
          ) : view === "checklist" ? (
            <ChecklistTab
              wedding={wedding}
              onSave={config.saveChecklistConfig}
              isCouple={role === "couple"}
            />
          ) : view === "photowall" && role === "couple" ? (
            <PhotowallTab showToast={showToast} />
          ) : view === "runsheet" ? (
            <RunsheetTab
              wedding={wedding}
              onSave={config.saveRunsheet}
              showToast={showToast}
              isReadOnly={role === "helper"}
              isDday={mode === "dday"}
              key={mode}
            />
          ) : (
            <SubmissionsView
              submissions={submissions}
              onViewReceipt={viewReceipt}
              onOpenApprove={openApprove}
              onReject={rejectSubmission}
            />
          )}
        </Suspense>
      </main>

      {/* MODALS */}
      <AngbaoPromptModal
        guest={angbaoPrompt}
        onDismiss={() => setAngbaoPrompt(null)}
        onConfirm={() => {
          const g = guests.find((x) => x.id === angbaoPrompt.id) || angbaoPrompt;
          setAngbaoPrompt(null);
          guestStore.setAngbao(g, true);
        }}
      />

      <GuestFormModal
        mode={modal}
        form={form}
        onFormChange={setForm}
        formNameError={formNameError}
        onClearError={() => setFormNameError("")}
        onClose={() => { setModal(null); setFormNameError(""); }}
        onSave={handleSaveGuest}
      />

      <CsvUploadModal
        open={modal === "upload"}
        csvText={csvText}
        onCsvTextChange={setCsvText}
        syncing={syncing}
        onDownloadTemplate={(csv) => download(csv, "guest-import-template.csv", "text/csv")}
        onClose={() => { setModal(null); setCsvText(""); }}
        onImport={handleImportCSV}
      />

      {setupOpen && (
        <div className="setup-modal-overlay" onClick={closeSetup}>
          <div
            className="setup-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="setup-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="setup-modal-hd">
              <div id="setup-modal-title" className="setup-modal-hd-title">
                {wedding === null ? "👋 Set up your wedding" : "Wedding Setup"}
              </div>
              <button type="button" className="setup-modal-close" aria-label="Close" onClick={closeSetup}>
                <Icon.X />
              </button>
            </div>
            <Suspense fallback={TAB_FALLBACK}>
              <WeddingSetupTab
                wedding={wedding}
                events={weddingEvents}
                onSaveEvents={config.saveEvents}
                onSave={async (nextForm) => { const ok = await config.saveWedding(nextForm); if (ok) setSetupOpen(false); }}
                onUnsavedChange={reportUnsaved}
                showToast={showToast}
              />
            </Suspense>
          </div>
        </div>
      )}

      <ApproveSubmissionModal
        sub={modal === "approve" ? approveSub : null}
        guests={guests}
        approveAmount={approveAmount}
        onApproveAmountChange={setApproveAmount}
        approveSearch={approveSearch}
        onApproveSearchChange={setApproveSearch}
        onViewReceipt={viewReceipt}
        onFinalize={finalizeApproval}
        onApproveAsNew={approveAsNewGuest}
        onClose={() => { setModal(null); setApproveSub(null); }}
      />

      <DeleteConfirmModal
        open={modal === "delete-confirm"}
        pendingDeletes={pendingDeletes}
        deleteTotalRows={deleteTotalRows}
        deleteNeedsTyping={deleteNeedsTyping}
        deleteBlocked={deleteBlocked}
        deleteConfirmText={deleteConfirmText}
        onDeleteConfirmTextChange={setDeleteConfirmText}
        safeDeleteEnabled={safeDeleteEnabled}
        onToggleSafeDelete={(checked) => {
          setSafeDeleteEnabled(checked);
          localStorage.setItem("safeDelete", checked ? "true" : "false");
          if (!checked) setDeleteConfirmText("");
        }}
        onClose={closeDeleteModal}
        onConfirm={confirmDelete}
      />

      {/* TOAST */}
      {toast && (
        <div className="toast">
          <span>{toast.message}</span>
          {toast.onUndo && <button className="toast-undo" onClick={toast.onUndo}>Undo</button>}
        </div>
      )}
    </div>
  );
}