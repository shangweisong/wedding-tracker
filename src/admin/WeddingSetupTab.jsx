import { useState, useEffect } from "react";
import { cleanName, cleanVenueName, cleanVenueAddress } from "../lib/validation.js";
import { MAX_PIN, cleanPin } from "../lib/openRsvp.js";
import { blankEvent } from "../lib/eventDiff.js";
import { EVENT_AUDIENCES } from "../lib/eventVisibility.js";
import { MAX_PLUS_ONES, plusOneLimits, speechGroups } from "../lib/rsvpGroupSettings.js";
import { DEFAULT_NAME_ORDER, cleanNameOrder, coupleName } from "../lib/coupleName.js";
import { LOCALES } from "../i18n/index.jsx";
import "./WeddingSetupTab.css";

// Locales guests can switch to on the public page (English is the source).
const TRANSLATABLE_LOCALES = Object.keys(LOCALES).filter((code) => code !== "en");

// Generates time options every 15 minutes in 12h format (stored as HH:MM 24h).
function makeTimeOpts(startH, endH) {
  const opts = [{ label: "— not set —", value: "" }];
  for (let h = startH; h <= endH; h++) {
    for (let m = 0; m < 60; m += 15) {
      if (h === endH && m > 0) break;
      const hh = String(h).padStart(2, "0");
      const mm = String(m).padStart(2, "0");
      const period = h < 12 ? "AM" : "PM";
      const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
      opts.push({ label: `${h12}:${mm} ${period}`, value: `${hh}:${mm}` });
    }
  }
  return opts;
}

// Solemnisation + tea ceremony: no constraint
const ALL_TIME_OPTIONS = makeTimeOpts(0, 23);
// Meal groups
const LUNCH_TIME_OPTIONS = makeTimeOpts(12, 16);
const DINNER_TIME_OPTIONS = makeTimeOpts(16, 22);

const blankForm = {
  bride_name: "",
  groom_name: "",
  wedding_date: "",
  venue_name: "",
  venue_address: "",
  ceremony_time: "",
  dinner_time: "",
  tea_ceremony_time: "",
  enable_smart_rsvp: false,
  primary_meal_event_id: "",
  enable_open_rsvp: false,
  rsvp_pin: "",
  enable_photowall: false,
  photowall_pin: "",
  name_order: DEFAULT_NAME_ORDER,
  plus_one_limits: plusOneLimits(),
  speech_groups: speechGroups(),
};

// Map a persisted wedding_events row into the local editable draft shape.
function toDraft(e) {
  return {
    _key: e.id || `new_${Math.random().toString(36).slice(2)}`,
    id: e.id,
    name: e.name || "",
    event_date: e.event_date || "",
    start_time: e.start_time ? String(e.start_time).slice(0, 5) : "",
    location: e.location || "",
    requires_meal: !!e.requires_meal,
    requires_headcount: e.requires_headcount !== false,
    is_active: e.is_active !== false,
    content_translations: e.content_translations && typeof e.content_translations === "object" ? e.content_translations : {},
    audience_groups: Array.isArray(e.audience_groups) ? e.audience_groups : [],
  };
}

// The form's fields as saved.
function formValues(wedding) {
  return {
    bride_name: wedding.bride_name || "",
    groom_name: wedding.groom_name || "",
    wedding_date: wedding.wedding_date || "",
    venue_name: wedding.venue_name || "",
    venue_address: wedding.venue_address || "",
    ceremony_time: wedding.ceremony_time || "",
    dinner_time: wedding.dinner_time || "",
    tea_ceremony_time: wedding.tea_ceremony_time || "",
    enable_smart_rsvp: !!wedding.enable_smart_rsvp,
    primary_meal_event_id: wedding.primary_meal_event_id || "",
    enable_open_rsvp: !!wedding.enable_open_rsvp,
    rsvp_pin: wedding.rsvp_pin || "",
    enable_photowall: !!wedding.enable_photowall,
    photowall_pin: wedding.photowall_pin || "",
    name_order: cleanNameOrder(wedding.name_order),
    plus_one_limits: plusOneLimits(wedding.plus_one_limits),
    speech_groups: speechGroups(wedding.speech_groups),
  };
}

// Leaves out what isn't an edit: row keys, and the order groups were ticked in.
const comparable = (form, events) => JSON.stringify([
  { ...form, speech_groups: speechGroups(form.speech_groups) },
  events.map((e) => ({ ...e, _key: undefined })),
]);

export default function WeddingSetupTab({ wedding, events = [], onSave, onSaveEvents, onUnsavedChange, showToast }) {
  const [form, setForm] = useState(blankForm);
  const [draftEvents, setDraftEvents] = useState([]);
  const [transLocale, setTransLocale] = useState(""); // "" = editing English only

  useEffect(() => {
    if (wedding) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setForm(formValues(wedding));
    }
  }, [wedding]);

  // Re-sync the editable list whenever the persisted events change (after a save).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraftEvents(Array.isArray(events) ? events.map(toDraft) : []);
  }, [events]);

  const isUnsaved = wedding !== undefined
    && comparable(form, draftEvents) !== comparable(wedding ? formValues(wedding) : blankForm, (events || []).map(toDraft));
  useEffect(() => {
    onUnsavedChange?.("setup", isUnsaved);
    return () => onUnsavedChange?.("setup", false);
  }, [isUnsaved, onUnsavedChange]);

  if (wedding === undefined) {
    return (
      <>
        <div className="empty"><div className="empty-icon">⏳</div><div className="empty-text">Loading…</div></div>
      </>
    );
  }

  // Missing until the database has been updated (speech_groups, 0003).
  const groupSettingsReady = wedding === null || "speech_groups" in wedding;

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const setEvent = (key, i) => (e) => {
    const value = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setDraftEvents((prev) => prev.map((ev, j) => (j === i ? { ...ev, [key]: value } : ev)));
  };

  // Update one translated field (name/location) of an event for the active locale.
  const setEventTr = (i, field, value) =>
    setDraftEvents((prev) => prev.map((ev, j) => {
      if (j !== i) return ev;
      const ct = { ...(ev.content_translations || {}) };
      ct[transLocale] = { ...(ct[transLocale] || {}), [field]: value };
      return { ...ev, content_translations: ct };
    }));

  // Toggle one relationship group in an event's audience (#131).
  const toggleEventAudience = (i, group) =>
    setDraftEvents((prev) => prev.map((ev, j) => {
      if (j !== i) return ev;
      const groups = Array.isArray(ev.audience_groups) ? ev.audience_groups : [];
      return {
        ...ev,
        audience_groups: groups.includes(group) ? groups.filter((g) => g !== group) : [...groups, group],
      };
    }));

  const addEvent = () =>
    setDraftEvents((prev) => [...prev, { ...blankEvent(), _key: `new_${Math.random().toString(36).slice(2)}` }]);

  const removeEvent = (i) => setDraftEvents((prev) => prev.filter((_, j) => j !== i));

  const timesOutOfOrder =
    form.ceremony_time && form.dinner_time && form.dinner_time < form.ceremony_time;

  // Persisted events that collect a meal — the only valid meal-event designations.
  const mealEventOptions = (events || []).filter((e) => e.requires_meal);
  const noMealEvent = form.enable_smart_rsvp && !form.primary_meal_event_id;

  const saveEventsOnly = async () => {
    if (!onSaveEvents) return;
    await onSaveEvents(draftEvents);
  };

  const save = async () => {
    const bride = cleanName(form.bride_name);
    const groom = cleanName(form.groom_name);
    const venueName = cleanVenueName(form.venue_name);
    if (!bride || !groom || !venueName) {
      showToast("Please fill in both names and the venue before saving");
      return;
    }
    if (!form.wedding_date) {
      showToast("Please add a wedding date — it's needed for the confirmation email and calendar invite");
      return;
    }
    // Open RSVP without a PIN would leave the form open to anyone who finds
    // the URL — the server (upsert_wedding_config) enforces the same rule.
    if (form.enable_open_rsvp && !cleanPin(form.rsvp_pin)) {
      showToast("Please set an RSVP PIN before enabling Open RSVP");
      return;
    }
    // Same rule for the photowall (#138) — enforced server-side too.
    if (form.enable_photowall && !cleanPin(form.photowall_pin)) {
      showToast("Please set a Photowall PIN before enabling the photowall");
      return;
    }
    // Flush any event edits first so the meal-event designation references saved ids.
    if (form.enable_smart_rsvp && onSaveEvents) {
      const ok = await onSaveEvents(draftEvents);
      if (ok === false) return;
    }
    onSave({
      bride_name: bride,
      groom_name: groom,
      wedding_date: form.wedding_date || null,
      venue_name: venueName,
      venue_address: cleanVenueAddress(form.venue_address),
      ceremony_time: form.ceremony_time || null,
      dinner_time: form.dinner_time || null,
      tea_ceremony_time: form.tea_ceremony_time || null,
      enable_smart_rsvp: form.enable_smart_rsvp,
      primary_meal_event_id: form.enable_smart_rsvp ? (form.primary_meal_event_id || null) : null,
      enable_open_rsvp: form.enable_open_rsvp,
      rsvp_pin: cleanPin(form.rsvp_pin),
      enable_photowall: form.enable_photowall,
      photowall_pin: cleanPin(form.photowall_pin),
      name_order: cleanNameOrder(form.name_order),
      ...(groupSettingsReady && { plus_one_limits: form.plus_one_limits, speech_groups: form.speech_groups }),
    });
  };

  return (
    <>
      <div className="setup-tab">
        <div className="setup-card">
          {wedding === null && (
            <div className="setup-hint-banner">
              👋 Fill in your wedding details below — they're used for the RSVP
              confirmation email, calendar invite, and reminders.
            </div>
          )}
          <div className="setup-form-grid">
            <div className="setup-form-group">
              <label className="setup-form-label" htmlFor="setup-bride-s-name">Bride's name</label>
              <input id="setup-bride-s-name" className="setup-form-input" value={form.bride_name} onChange={set("bride_name")} placeholder="e.g. Siew Yong" />
            </div>
            <div className="setup-form-group">
              <label className="setup-form-label" htmlFor="setup-groom-s-name">Groom's name</label>
              <input id="setup-groom-s-name" className="setup-form-input" value={form.groom_name} onChange={set("groom_name")} placeholder="e.g. Wei Ming" />
            </div>

            {/* Applies everywhere the pair is shown — public page, RSVP form,
                emails, calendar invite and the browser tab title. */}
            <div className="setup-form-group full">
              <label className="setup-form-label" htmlFor="setup-name-order">Name order</label>
              <select id="setup-name-order" className="setup-form-select" value={form.name_order} onChange={set("name_order")}>
                <option value="bride_first">Bride's name first</option>
                <option value="groom_first">Groom's name first</option>
              </select>
              <div style={{ fontSize: 12, color: "var(--brown)", marginTop: 4 }}>
                {coupleName(form)
                  ? `Shown as “${coupleName(form)}” on your wedding page, RSVP form and emails`
                  : "Fill in both names to preview how they'll appear"}
              </div>
            </div>

            <div className="setup-form-group">
              <label className="setup-form-label" htmlFor="setup-wedding-date">Wedding date <span style={{ color: "#c0392b", fontWeight: 400 }}>*</span></label>
              <input id="setup-wedding-date" className="setup-form-input" type="date" value={form.wedding_date} onChange={set("wedding_date")} required />
              {!form.wedding_date && <div style={{ fontSize: 12, color: "var(--brown)", marginTop: 4 }}>Required for confirmation email, calendar invite &amp; countdown</div>}
            </div>
            <div className="setup-form-group" />

            <div className="setup-form-group full">
              <label className="setup-form-label" htmlFor="setup-venue-name">Venue name</label>
              <input id="setup-venue-name" className="setup-form-input" value={form.venue_name} onChange={set("venue_name")} placeholder="e.g. The Grand Ballroom" />
            </div>
            <div className="setup-form-group full">
              <label className="setup-form-label" htmlFor="setup-venue-address">Venue address</label>
              <textarea id="setup-venue-address" className="setup-form-textarea" value={form.venue_address} onChange={set("venue_address")} placeholder="e.g. 123 Wedding Ave, Singapore" />
            </div>

            <div className="setup-form-group">
              <label className="setup-form-label" htmlFor="setup-solemnisation-time">Solemnisation time</label>
              <select id="setup-solemnisation-time" className="setup-form-select" value={form.ceremony_time} onChange={set("ceremony_time")}>
                {ALL_TIME_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div className="setup-form-group">
              <label className="setup-form-label" htmlFor="setup-tea-ceremony-time">Tea ceremony time <span style={{ color: "var(--brown)", fontWeight: 400 }}>(optional)</span></label>
              <select id="setup-tea-ceremony-time" className="setup-form-select" value={form.tea_ceremony_time} onChange={set("tea_ceremony_time")}>
                {ALL_TIME_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div className="setup-form-group">
              <label className="setup-form-label" htmlFor="setup-meal-time">Meal time</label>
              <select id="setup-meal-time" className="setup-form-select" value={form.dinner_time} onChange={set("dinner_time")}>
                <option value="">— not set —</option>
                <optgroup label="Lunch (12 PM – 4 PM)">
                  {LUNCH_TIME_OPTIONS.slice(1).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </optgroup>
                <optgroup label="Evening Reception (4 PM – 10 PM)">
                  {DINNER_TIME_OPTIONS.slice(1).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </optgroup>
              </select>
            </div>

            {timesOutOfOrder && (
              <div className="setup-warn">⚠️ Meal time is before ceremony time — double check this is correct.</div>
            )}

            <div className="setup-actions">
              <button className="btn btn-gold" onClick={save}>Save wedding details</button>
            </div>
          </div>
        </div>

        {/* ── SMART RSVP (per-event attendance) ── */}
        <div className="setup-card">
          <div className="setup-card-hd">
            <div>
              <div className="setup-card-title">Smart RSVP</div>
              <div className="setup-card-sub">
                Let guests RSVP to each event (tea ceremony, solemnisation, banquet…) individually.
                When off, the RSVP form asks a single yes/no as before.
              </div>
            </div>
            <label className="setup-switch">
              <input
                type="checkbox"
                aria-label="Smart RSVP"
                checked={form.enable_smart_rsvp}
                onChange={(e) => setForm((f) => ({ ...f, enable_smart_rsvp: e.target.checked }))}
              />
              <span className="setup-switch-track" />
            </label>
          </div>

          {form.enable_smart_rsvp && (
            <div className="smart-body">
              {!wedding?.id && (
                <div className="smart-warn">Save your wedding details first, then add events below.</div>
              )}

              {draftEvents.length > 0 && (
                <div className="setup-form-group" style={{ maxWidth: 260 }}>
                  <label className="setup-form-label" htmlFor="setup-translate-event-names-to">Translate event names to</label>
                  <select id="setup-translate-event-names-to" className="setup-form-select" value={transLocale} onChange={(e) => setTransLocale(e.target.value)}>
                    <option value="">English only</option>
                    {TRANSLATABLE_LOCALES.map((code) => (
                      <option key={code} value={code}>{LOCALES[code].label}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="smart-events">
                {draftEvents.length === 0 && (
                  <div className="smart-empty">No events yet — add the events guests can RSVP to.</div>
                )}
                {draftEvents.map((ev, i) => (
                  <div key={ev._key} className={`smart-event${ev.is_active ? "" : " inactive"}`}>
                    <button type="button" className="smart-event-remove" onClick={() => removeEvent(i)} aria-label="Remove event">✕</button>
                    <div className="setup-form-group full">
                      <label className="setup-form-label">Event name</label>
                      <input className="setup-form-input" value={ev.name} onChange={setEvent("name", i)} placeholder="e.g. Tea Ceremony" />
                    </div>
                    <div className="setup-form-group">
                      <label className="setup-form-label">Date <span style={{ fontWeight: 400 }}>(optional)</span></label>
                      <input className="setup-form-input" type="date" value={ev.event_date} onChange={setEvent("event_date", i)} />
                    </div>
                    <div className="setup-form-group">
                      <label className="setup-form-label">Time <span style={{ fontWeight: 400 }}>(optional)</span></label>
                      <select className="setup-form-select" value={ev.start_time} onChange={setEvent("start_time", i)}>
                        {ALL_TIME_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </div>
                    <div className="setup-form-group full">
                      <label className="setup-form-label">Location <span style={{ fontWeight: 400 }}>(optional)</span></label>
                      <input className="setup-form-input" value={ev.location} onChange={setEvent("location", i)} placeholder="e.g. Family home" />
                    </div>
                    <div className="smart-checks">
                      <label className="smart-check">
                        <input type="checkbox" checked={ev.requires_meal} onChange={setEvent("requires_meal", i)} />
                        Collects meal choice
                      </label>
                      <label className="smart-check">
                        <input type="checkbox" checked={ev.requires_headcount} onChange={setEvent("requires_headcount", i)} />
                        Counts toward headcount
                      </label>
                      <label className="smart-check">
                        <input type="checkbox" checked={ev.is_active} onChange={setEvent("is_active", i)} />
                        Active
                      </label>
                    </div>

                    <div className="setup-form-group full">
                      <label className="setup-form-label">
                        Show to <span style={{ fontWeight: 400 }}>(none checked = shown to everyone)</span>
                      </label>
                      <div className="smart-checks">
                        {EVENT_AUDIENCES.map((group) => (
                          <label key={group} className="smart-check" style={{ textTransform: "capitalize" }}>
                            <input
                              type="checkbox"
                              checked={(ev.audience_groups || []).includes(group)}
                              onChange={() => toggleEventAudience(i, group)}
                            />
                            {group}
                          </label>
                        ))}
                      </div>
                    </div>

                    {transLocale && (
                      <div className="smart-tr full">
                        <div className="smart-tr-label">{LOCALES[transLocale].label} translation</div>
                        <input
                          className="setup-form-input"
                          value={ev.content_translations?.[transLocale]?.name || ""}
                          onChange={(e) => setEventTr(i, "name", e.target.value)}
                          placeholder={ev.name ? `${ev.name} →` : "Event name translation"}
                        />
                        <input
                          className="setup-form-input"
                          style={{ marginTop: 8 }}
                          value={ev.content_translations?.[transLocale]?.location || ""}
                          onChange={(e) => setEventTr(i, "location", e.target.value)}
                          placeholder={ev.location ? `${ev.location} →` : "Location translation (optional)"}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <button type="button" className="smart-add" onClick={addEvent}>+ Add event</button>

              <div className="setup-form-group">
                <label className="setup-form-label" htmlFor="setup-meal-choice-comes-from">Meal choice comes from</label>
                <select
                  id="setup-meal-choice-comes-from"
                  className="setup-form-select"
                  value={form.primary_meal_event_id || ""}
                  onChange={set("primary_meal_event_id")}
                >
                  <option value="">— none —</option>
                  {mealEventOptions.map((e) => (
                    <option key={e.id} value={e.id}>{e.name || "Untitled event"}</option>
                  ))}
                </select>
                {noMealEvent && (
                  <div className="smart-warn">
                    Pick which event's meal feeds each guest's meal choice (used by seating & catering).
                    {mealEventOptions.length === 0 && " Mark an event as “Collects meal choice” and save events first."}
                  </div>
                )}
              </div>

              <div className="smart-events-actions">
                <button type="button" className="btn btn-outline" onClick={saveEventsOnly} disabled={!wedding?.id}>
                  Save events
                </button>
              </div>
            </div>
          )}
        </div>

        {/* ── ADDITIONAL GUESTS ── */}
        <div className="setup-card">
          <div className="setup-card-title">Additional guests</div>
          <div className="setup-card-sub">
            {groupSettingsReady
              ? "The most each guest can add on the RSVP form, by how they know you. “Other” also covers guests who don’t say. If you lower a limit, replies already sent stay as they are, but a guest who submits again keeps only as many as the new limit."
              : "⚠️ To change these, run supabase/setup.sql again in the Supabase SQL Editor (it keeps your data), then refresh."}
          </div>
          <div className="setup-form-grid" style={{ marginTop: 14 }}>
            {EVENT_AUDIENCES.map((group) => (
              <div key={group} className="setup-form-group">
                <label className="setup-form-label" htmlFor={`plus-ones-${group}`}>{group}</label>
                <select
                  id={`plus-ones-${group}`}
                  className="setup-form-select"
                  disabled={!groupSettingsReady}
                  value={form.plus_one_limits[group]}
                  onChange={(e) => setForm((f) => ({
                    ...f, plus_one_limits: { ...f.plus_one_limits, [group]: Number(e.target.value) },
                  }))}
                >
                  {Array.from({ length: MAX_PLUS_ONES + 1 }, (_, n) => (
                    <option key={n} value={n}>{n === 0 ? "None" : `Up to ${n}`}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>

        {/* ── SPEECHES ── */}
        <div className="setup-card">
          <div className="setup-card-title">Speeches</div>
          <div className="setup-card-sub">
            {groupSettingsReady
              ? "Who the RSVP form asks about giving a speech. “Other” also covers guests who don’t say how they know you. Answers you already have are kept."
              : "⚠️ To change this, run supabase/setup.sql again in the Supabase SQL Editor (it keeps your data), then refresh."}
          </div>
          <div className="smart-checks" role="group" aria-label="Ask about a speech" style={{ marginTop: 14 }}>
            {EVENT_AUDIENCES.map((group) => (
              <label key={group} className="smart-check" style={{ textTransform: "capitalize" }}>
                <input
                  type="checkbox"
                  disabled={!groupSettingsReady}
                  checked={form.speech_groups.includes(group)}
                  onChange={(e) => setForm((f) => ({
                    ...f,
                    speech_groups: e.target.checked
                      ? [...f.speech_groups, group]
                      : f.speech_groups.filter((g) => g !== group),
                  }))}
                />
                {group}
              </label>
            ))}
          </div>
        </div>

        {/* ── OPEN RSVP (self-registration, #126) ── */}
        <div className="setup-card">
          <div className="setup-card-hd">
            <div>
              <div className="setup-card-title">Open RSVP</div>
              <div className="setup-card-sub">
                Let guests register themselves: names are not checked against your guest list —
                anyone with the RSVP link and the PIN can RSVP. Self-registered guests are
                flagged 🆕 in the RSVP tab so you can cross-check the list before the big day.
              </div>
            </div>
            <label className="setup-switch">
              <input
                type="checkbox"
                aria-label="Open RSVP"
                checked={form.enable_open_rsvp}
                onChange={(e) => setForm((f) => ({ ...f, enable_open_rsvp: e.target.checked }))}
              />
              <span className="setup-switch-track" />
            </label>
          </div>

          {form.enable_open_rsvp && (
            <div className="smart-body">
              <div className="setup-form-group" style={{ maxWidth: 260 }}>
                <label className="setup-form-label" htmlFor="setup-rsvp-pin-required">RSVP PIN (required)</label>
                <input
                  id="setup-rsvp-pin-required"
                  className="setup-form-input"
                  value={form.rsvp_pin}
                  maxLength={MAX_PIN}
                  onChange={set("rsvp_pin")}
                  placeholder="e.g. jamie-alex-2026"
                />
              </div>
              <div className="smart-warn">
                Share this PIN on your invitation — it keeps strangers who find the link from
                filling your guest list. A word or phrase is harder to guess than a short
                number. Guests opening a personal RSVP link never need it.
              </div>
            </div>
          )}
        </div>

        {/* ── GUEST PHOTOWALL (#138) ── */}
        <div className="setup-card">
          <div className="setup-card-hd">
            <div>
              <div className="setup-card-title">Guest Photowall</div>
              <div className="setup-card-sub">
                Let guests share photos on your wedding page. Photos appear immediately and you
                can hide or delete any of them from the Photowall tab. Uploads need the PIN
                below — share it on the invitation or at the venue.
              </div>
            </div>
            <label className="setup-switch">
              <input
                type="checkbox"
                aria-label="Guest Photowall"
                checked={form.enable_photowall}
                onChange={(e) => setForm((f) => ({ ...f, enable_photowall: e.target.checked }))}
              />
              <span className="setup-switch-track" />
            </label>
          </div>

          {form.enable_photowall && (
            <div className="smart-body">
              <div className="setup-form-group" style={{ maxWidth: 260 }}>
                <label className="setup-form-label" htmlFor="setup-photowall-pin-required">Photowall PIN (required)</label>
                <input
                  id="setup-photowall-pin-required"
                  className="setup-form-input"
                  value={form.photowall_pin}
                  maxLength={MAX_PIN}
                  onChange={set("photowall_pin")}
                  placeholder="e.g. say-cheese-2026"
                />
              </div>
              <div className="smart-warn">
                The PIN keeps strangers who find your page from posting photos. It can be the
                same as your RSVP PIN, or different — e.g. only revealed on a sign at the
                venue so uploads start on the day itself.
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
