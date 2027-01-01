import { useState, useEffect, useCallback, useRef } from "react";
import { sb, isDemoMode, supabase } from "../../lib/supabase.js";
import { applyCheckin } from "../../lib/checkin.js";
import { nextFreeDraw } from "../../lib/draw.js";
import { shouldPromptAngbao, applyAngbaoReceived } from "../../lib/angbao.js";
import { guestFetchPlan } from "../../lib/guestSource.js";
import { cleanName, cleanNotes, cleanTable, cleanParty, cleanAmount } from "../../lib/validation.js";
import { parseCSV, dedupeGuestImports } from "../../lib/csv.js";
import { resolveDeletion } from "../../lib/guestSelection.js";
import { applyRsvpMirror, eventAnswers, eventAnswerWrite } from "../../lib/eventEdit.js";
import { needsSentUpdate } from "../../lib/invitationLog.js";
import { mergePolledGuests } from "../../lib/polling.js";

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

// Manages guest list loading, polling, optimistic mutations, check-in, angbao,
// CSV import, merge, and seating reset.
export function useGuests({
  unlocked,
  role,
  wedding,
  weddingEvents,
  eventRsvps,
  setEventRsvps,
  loadEventRsvps,
  loadDuplicates,
  showToast,
  clearToast,
  onAngbaoPrompt,
  angbaoEnabled,
}) {
  const [guests, setGuests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [guestLoadError, setGuestLoadError] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Guests with an in-flight write (or a focused amount input) must not be
  // overwritten by the 5-second poll, or a helper's keystrokes get clobbered.
  const pendingIds = useRef(new Set());
  const editingId = useRef(null);
  // Debounce timers for angbao-amount persistence, keyed by guest id.
  const amountTimers = useRef({});
  const showToastRef = useRef(showToast);
  useEffect(() => { showToastRef.current = showToast; }, [showToast]);

  // On a failed write, keep the optimistic value (don't yank it back — a wifi
  // blip mid-tap shouldn't undo what the helper just did) and warn them. The
  // next clean poll reconciles against the server.
  const syncFail = useCallback((msg) => {
    showToastRef.current?.(msg || "Not saved — check connection");
  }, []);

  const loadGuests = useCallback(async () => {
    if (isDemoMode) {
      // No server to re-read: seed once, so Refresh keeps local changes.
      setGuests((prev) => (prev.length ? prev : DEMO_GUESTS));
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
      showToastRef.current?.("Failed to load guests");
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
    if (isDemoMode) return;
    const unsub = sb.subscribeToChanges("guests", loadGuests);
    return unsub;
  }, [unlocked, loadGuests]);

  // Guests are polled but event answers aren't, so refetch them whenever anyone's
  // RSVP changes. Otherwise the per-event counts lag behind the overall totals.
  const rsvpVersion = guests.map((g) => `${g.id}:${g.rsvp_status}:${g.rsvp_at}`).join();
  useEffect(() => {
    if (!unlocked) return;
    loadEventRsvps();
  }, [unlocked, loadEventRsvps, rsvpVersion]);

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
      if (shouldPromptAngbao(guest, checkingIn, angbaoEnabled)) {
        onAngbaoPrompt?.(guest);
      }
      showToastRef.current?.(
        checkingIn ? `✓ ${guest.name} checked in` : `${guest.name} unchecked`,
        () => { clearToast?.(); persistCheckin(guest, guest.checked_in); }
      );
    }
  };

  // Mint (or re-read) a guest's lucky-draw number once their angbao is confirmed.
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

  // Set a guest's angbao-received state (both roles, #151).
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
      clearToast?.();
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
    showToastRef.current?.(
      received
        ? (drawN ? `🧧 ${guest.name} — angbao received · Draw #${drawN}` : `🧧 ${guest.name} — angbao received`)
        : `${guest.name} — angbao cleared`,
      undo
    );
  };

  // Generic optimistic update used by RsvpTab and SeatingTab for RSVP/seating edits.
  const updateGuest = async (id, patch) => {
    setGuests((g) => g.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    if (isDemoMode) return true;
    try {
      await sb.update("guests", id, patch);
      return true;
    } catch {
      showToastRef.current?.("Not saved — check connection");
      return false;
    }
  };

  // Update angbao amount. Optimistic locally + debounced persist (~400ms).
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
        showToastRef.current?.("Not saved — check connection");
        return;
      }
    }
    showToastRef.current?.(`${targets.length} invitation${targets.length !== 1 ? "s" : ""} marked as ${sent ? "sent" : "not sent"}`);
  };

  // Manual per-event attendance logging (#78, Phase 6).
  const setEventResponse = async (guest, eventId, patch) => {
    const mealEventId = wedding?.primary_meal_event_id || null;
    const writeFor = (saved) => eventAnswerWrite(
      guest, eventAnswers(guests, weddingEvents, saved, mealEventId).get(guest.id) || [], eventId, patch,
    );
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
      const latest = await loadEventRsvps();
      if (!latest) throw new Error("event answers unavailable");
      const { insert, updates } = writeFor(latest);
      if (insert.length) {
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
      showToastRef.current?.("Could not update attendance — check connection");
    }
  };

  // Save guest (add/edit). Returns true on success so callers can close the modal.
  const saveGuest = async (form, editGuest) => {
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
        showToastRef.current?.("Guest updated");
      } else {
        const newGuest = { ...data, id: isDemoMode ? Date.now() : undefined };
        if (!isDemoMode) {
          const res = await sb.insert("guests", data);
          if (Array.isArray(res)) setGuests((g) => [...g, res[0]]);
        } else {
          setGuests((g) => [...g, newGuest]);
        }
        showToastRef.current?.("Guest added");
      }
      return true;
    } catch (err) {
      console.error("[saveGuest] failed:", err);
      syncFail("Could not save guest — check connection");
      return false;
    }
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

  // Undo a delete by re-inserting the guests (new ids are assigned by the DB).
  const undoDeletes = async (list) => {
    clearToast?.();
    for (const guest of list) await restoreGuest(guest);
  };

  // Delete one or more guests — optimistic removal with an Undo toast.
  const deleteGuests = async (list) => {
    const { roots, removedIds } = resolveDeletion(new Set(list.map((g) => g.id)), guests);
    if (roots.length === 0) {
      if (list.length > 0) showToastRef.current?.("Already removed");
      return;
    }
    const gone = new Set(removedIds);
    setGuests((g) => g.filter((x) => !gone.has(x.id)));
    if (!isDemoMode) {
      const results = await Promise.allSettled(roots.map((g) => sb.delete("guests", g.id)));
      if (results.some((r) => r.status === "rejected")) {
        return syncFail("Could not remove guest — check connection");
      }
    }
    const label = roots.length === 1
      ? `${roots[0].name} removed`
      : `${roots.length} guests removed`;
    showToastRef.current?.(label, () => undoDeletes(roots));
  };

  // Fold a near-duplicate guest into the canonical one via atomic RPC.
  const mergeGuests = async (canonicalId, duplicateId) => {
    if (isDemoMode) return false;
    pendingIds.current.add(canonicalId);
    pendingIds.current.add(duplicateId);
    try {
      await sb.rpc("merge_guests", {
        p_canonical_id: canonicalId,
        p_duplicate_id: duplicateId,
      });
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
    showToastRef.current?.("Guests merged");
    return true;
  };

  const resetSeating = async () => {
    setGuests((g) => g.map((x) => ({ ...x, table_id: null, table_number: "" })));
    if (!isDemoMode) {
      try {
        const { error } = await supabase.from("guests").update({ table_id: null, table_number: "" }).not("id", "is", null);
        if (error) throw error;
      } catch { syncFail("Could not reset seating — check connection"); }
    }
    showToastRef.current?.("All seat assignments cleared");
  };

  // CSV import. Returns true on success so callers can close/clear modal.
  const importCSV = async (csvText) => {
    const parsed = parseCSV(csvText);
    if (!parsed.length) { showToastRef.current?.("No valid guests found in CSV"); return false; }
    const { unique, skipped } = dedupeGuestImports(parsed, guests);
    if (!unique.length) {
      showToastRef.current?.(`All ${parsed.length} ${parsed.length === 1 ? "guest is" : "guests are"} already in the list — nothing imported`);
      return false;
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
        syncFail("CSV import failed partway — check connection");
        return false;
      }
      setSyncing(false);
    }
    showToastRef.current?.(
      `${unique.length} ${unique.length === 1 ? "guest" : "guests"} imported` +
        (skipped.length ? `, ${skipped.length} ${skipped.length === 1 ? "duplicate" : "duplicates"} skipped` : "")
    );
    return true;
  };

  const startEditAmount = useCallback((id) => {
    editingId.current = id;
  }, []);

  const endEditAmount = useCallback((id) => {
    if (editingId.current === id) editingId.current = null;
  }, []);

  const resetGuestState = () => {
    setGuests([]);
  };

  return {
    guests,
    setGuests,
    loading,
    guestLoadError,
    syncing,
    startEditAmount,
    endEditAmount,
    syncFail,
    loadGuests,
    persist,
    toggleCheckIn,
    mintDraw,
    setAngbao,
    updateGuest,
    updateAmount,
    markInvitationsSent,
    setEventResponse,
    saveGuest,
    deleteGuests,
    mergeGuests,
    resetSeating,
    importCSV,
    resetGuestState,
  };
}
