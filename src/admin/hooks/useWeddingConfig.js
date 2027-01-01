import { useState, useEffect, useCallback, useRef } from "react";
import { sb, isDemoMode, supabase, HELPER_EMAIL } from "../../lib/supabase.js";
import { weddingFloorplansPlan } from "../../lib/weddingSource.js";
import { coupleName, cleanNameOrder } from "../../lib/coupleName.js";
import { diffEvents } from "../../lib/eventDiff.js";
import { normalizeFloorplans } from "../../lib/floorplan.js";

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
  plus_one_limits: {},
  speech_groups: null,
};

// Manages wedding configuration, smart-RSVP events, per-event RSVPs, and near-duplicate candidates.
export function useWeddingConfig({ unlocked, role, showToast }) {
  const [wedding, setWedding] = useState(undefined); // undefined = not fetched, null = no row yet, object = configured
  const [weddingLoadError, setWeddingLoadError] = useState(null); // why the last load failed
  const [helperExists, setHelperExists] = useState(null); // null = unknown
  const [weddingEvents, setWeddingEvents] = useState([]); // smart-RSVP event list (#78)
  const [eventRsvps, setEventRsvps] = useState([]); // guests' saved per-event answers (#78)
  const [duplicates, setDuplicates] = useState([]); // near-duplicate guest pairs awaiting review

  // Guards against a stale role-specific load overwriting a newer one: loadWedding
  // is re-created on `role` / `unlocked`, so two requests can be in flight
  // together — only the latest may commit.
  const weddingLoadGeneration = useRef(0);
  const showToastRef = useRef(showToast);
  useEffect(() => { showToastRef.current = showToast; }, [showToast]);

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
        setWeddingLoadError(null);
        setWedding(base ? { ...base, ...(budget || {}), ...(checklist || {}), ...(openRsvp || {}), ...(photowall || {}), floorplans } : base);
      }
    } catch (error) {
      if (generation === weddingLoadGeneration.current) {
        setWeddingLoadError(error);
        showToastRef.current?.("Failed to load wedding details");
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

  // Has the bridal team account been created? Unknown (so not mentioned) for a
  // helper, and until the database has auth_account_exists (0005).
  const loadHelperExists = useCallback(async () => {
    if (isDemoMode || role !== "couple") return;
    try {
      setHelperExists(await sb.rpc("auth_account_exists", { p_email: HELPER_EMAIL }));
    } catch {
      setHelperExists(null);
    }
  }, [role]);

  useEffect(() => {
    if (!unlocked) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadWedding();
    loadEvents();
    loadDuplicates();
    loadHelperExists();
  }, [unlocked, loadWedding, loadEvents, loadDuplicates, loadHelperExists]);

  const recheckSetup = () => { loadWedding(); loadEvents(); loadHelperExists(); };

  // Personalise the browser tab title once we know the couple's names.
  useEffect(() => {
    const couple = coupleName(wedding);
    if (couple) {
      document.title = `${couple} · Wedding Planner`;
    }
  }, [wedding]);

  const saveWedding = async (form) => {
    if (isDemoMode) {
      setWedding((w) => ({ ...(w || {}), ...form }));
      showToastRef.current?.("Wedding details saved");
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
      let groupError = null;
      if (form.plus_one_limits) {
        ({ error: groupError } = await supabase.from("weddings")
          .update({ plus_one_limits: form.plus_one_limits, speech_groups: form.speech_groups }).not("id", "is", null));
      }
      await loadWedding();
      showToastRef.current?.(groupError
        ? "Wedding details saved, but not the additional guest and speech settings — try again"
        : "Wedding details saved");
      return true;
    } catch {
      showToastRef.current?.("Could not save wedding details — check connection");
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
      showToastRef.current?.("Events saved");
      return true;
    }
    if (!wedding?.id) {
      showToastRef.current?.("Save your wedding details first, then add events");
      return false;
    }
    try {
      for (const id of toDelete) await sb.delete("wedding_events", id);
      for (const { id, patch } of toUpdate) await sb.update("wedding_events", id, patch);
      for (const row of toCreate) await sb.insert("wedding_events", { ...row, wedding_id: wedding.id });
      await loadEvents();
      showToastRef.current?.("Events saved");
      return true;
    } catch {
      showToastRef.current?.("Could not save events — check connection");
      return false;
    }
  };

  const saveWeddingPage = async (form) => {
    if (isDemoMode) {
      setWedding((w) => ({ ...(w || {}), ...form }));
      showToastRef.current?.("Wedding page saved");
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
      showToastRef.current?.("Wedding page saved");
      return true;
    } catch {
      showToastRef.current?.("Could not save wedding page — check connection");
      return false;
    }
  };

  // Merge a partial per-locale translation patch (e.g. bride_name / groom_name
  // from InviteModal) into weddings.content_translations while keeping every
  // other wedding-page column untouched.
  const saveContentTranslations = async (locale, patch) => {
    if (!wedding || !locale || locale === "en" || !patch || typeof patch !== "object") return false;
    const prevAll = wedding.content_translations && typeof wedding.content_translations === "object"
      ? wedding.content_translations
      : {};
    const nextLocale = { ...(prevAll[locale] || {}), ...patch };
    const nextTranslations = { ...prevAll, [locale]: nextLocale };
    if (isDemoMode) {
      setWedding((w) => (w ? { ...w, content_translations: nextTranslations } : w));
      showToastRef.current?.("Translated names saved");
      return true;
    }
    try {
      await sb.rpc("upsert_wedding_page", {
        p_slug:           wedding.slug || "",
        p_love_story:     wedding.love_story || "",
        p_dress_code:     wedding.dress_code || "",
        p_hero_image_url: wedding.hero_image_url || "",
        p_hero_focal_point: wedding.hero_focal_point || "center",
        p_fun_qa:         Array.isArray(wedding.fun_qa) ? wedding.fun_qa : [],
        p_rsvp_deadline:  wedding.rsvp_deadline || null,
        p_is_published:   !!wedding.is_published,
        p_meal_options:   wedding.meal_options || "",
        p_getting_there:  wedding.getting_there || "",
        p_theme:          wedding.theme || "minimal",
        p_enable_fun_rsvp_options: !!wedding.enable_fun_rsvp_options,
        p_smoking_notice: wedding.smoking_notice || "",
        p_parking_notice: wedding.parking_notice || "",
        p_extra_notice:   wedding.extra_notice || "",
        p_content_translations: nextTranslations,
        p_theme_tokens:   wedding.theme_tokens || {},
        p_section_photos: wedding.section_photos || {},
        p_lock_rsvp_after_deadline: !!wedding.lock_rsvp_after_deadline,
        p_wedding_timezone: wedding.wedding_timezone || "Asia/Singapore",
      });
      await loadWedding();
      showToastRef.current?.("Translated names saved");
      return true;
    } catch {
      showToastRef.current?.("Could not save translations — check connection");
      return false;
    }
  };

  // `quiet` is for the defaults filled in on first opening the tab: nothing the couple saved.
  const saveBudgetConfig = async ({ overall_budget_cap, budget_categories }, { quiet = false } = {}) => {
    if (isDemoMode) {
      setWedding((w) => ({ ...(w || {}), overall_budget_cap, budget_categories }));
      if (!quiet) showToastRef.current?.("Budget settings saved");
      return true;
    }
    try {
      await sb.rpc("upsert_budget_config", {
        p_overall_budget_cap: overall_budget_cap,
        p_budget_categories: budget_categories,
      });
      await loadWedding();
      if (!quiet) showToastRef.current?.("Budget settings saved");
      return true;
    } catch {
      showToastRef.current?.("Could not save budget settings — check connection");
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
      showToastRef.current?.("Could not save runsheet — check connection");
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
      showToastRef.current?.("Could not save floorplans — check connection");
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
      showToastRef.current?.("Could not save checklist — check connection");
      return false;
    }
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
      showToastRef.current?.("Could not save — check connection");
      await loadDuplicates();
    }
  };

  const resetConfigSessionData = () => {
    setEventRsvps([]);
    setDuplicates([]);
  };

  return {
    wedding,
    weddingLoadError,
    helperExists,
    recheckSetup,
    weddingEvents,
    eventRsvps,
    setEventRsvps,
    duplicates,
    loadWedding,
    loadEvents,
    loadEventRsvps,
    loadDuplicates,
    saveWedding,
    saveEvents,
    saveWeddingPage,
    saveContentTranslations,
    saveBudgetConfig,
    saveRunsheet,
    saveFloorplans,
    saveChecklistConfig,
    dismissDuplicate,
    resetConfigSessionData,
  };
}
