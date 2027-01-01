import { useState, useEffect, useMemo, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { sb, isDemoMode } from "../lib/supabase.js";
import { cleanName, cleanNotes, cleanParty, cleanRelationshipGroup, cleanFriendSubgroup, cleanEmail, cleanSpeech } from "../lib/validation.js";
import { LOCALES, useLocale } from "../i18n/index.jsx";
import { localizeWedding, TRANSLATABLE_FIELDS } from "../i18n/content.js";
import { localizeEvents } from "../lib/eventLocalize.js";
import { buildEventResponses, declineAllResponses, hydrateEventState, primaryAnsweredAllEvents, everyEventDeclined } from "../lib/rsvpFormPayload.js";
import { asksForSpeech, plusOneLimitFor } from "../lib/rsvpGroupSettings.js";
import { visibleEventsFor } from "../lib/eventVisibility.js";
import { MAX_PIN, cleanPin, isOpenMode, openRsvpErrorKey, registerResultErrorKey } from "../lib/openRsvp.js";
import { isRsvpLocked } from "../lib/rsvpDeadline.js";
import { sanitizeThemeTokens, isCompleteThemeTokens, themeTokenStyle } from "../lib/themeTokens.js";
import CoupleName from "../shared/CoupleName.jsx";
import { coupleName, partyOrder } from "../lib/coupleName.js";
import LanguageSwitcher from "../i18n/LanguageSwitcher.jsx";
import { formatDate } from "./rsvpFormat.js";
import { ConfirmationView, RsvpClosedNotice } from "./RsvpStatusViews.jsx";
import FieldError from "./FieldError.jsx";
import NameSearchField from "./NameSearchField.jsx";
import { SmartEventsSection, LegacyAttendanceSection } from "./RsvpAttendanceSections.jsx";
import "./RsvpPage.css";

const RELATIONSHIP_OPTIONS = [
  { value: "family", labelKey: "rsvp.rel.family" },
  { value: "colleagues", labelKey: "rsvp.rel.colleagues" },
  { value: "friends", labelKey: "rsvp.rel.friends" },
  { value: "other", labelKey: "rsvp.rel.other" },
];

const FRIEND_SUBGROUP_OPTIONS = [
  { value: "army", labelKey: "rsvp.friend.army" },
  { value: "primary_school", labelKey: "rsvp.friend.primary_school" },
  { value: "secondary_school", labelKey: "rsvp.friend.secondary_school" },
  { value: "tertiary", labelKey: "rsvp.friend.tertiary" },
  { value: "university", labelKey: "rsvp.friend.university" },
  { value: "other", labelKey: "rsvp.friend.other" },
];

// Opt-in playful options (#42) — appended only when the couple enables
// `enable_fun_rsvp_options` in Wedding Setup.
const FUN_RELATIONSHIP_OPTION = { value: "complicated", labelKey: "rsvp.rel.complicated" };
const FUN_FRIEND_SUBGROUP_OPTION = { value: "secret", labelKey: "rsvp.friend.secret" };

const PRIMARY_KEY = "__primary__";

export default function RsvpPage() {
  const { t, locale } = useLocale();
  const dtLocale = locale === "zh-TW" ? "zh-TW" : "en-GB";
  const [searchParams] = useSearchParams();
  const urlToken = searchParams.get("token") || "";

  const [wedding, setWedding] = useState(null);
  const w = localizeWedding(wedding, locale);

  const availableLocales = useMemo(() => {
    if (!wedding?.content_translations) return ["en"];
    const populated = ["en"];
    for (const code of Object.keys(LOCALES)) {
      if (code === "en") continue;
      const tr = wedding.content_translations[code];
      if (!tr || typeof tr !== "object") continue;
      const hasField = TRANSLATABLE_FIELDS.some((f) => typeof tr[f] === "string" && tr[f].trim() !== "");
      const hasQA = Array.isArray(tr.fun_qa) && tr.fun_qa.some((item) => typeof item?.answer === "string" && item.answer.trim() !== "");
      if (hasField || hasQA) populated.push(code);
    }
    return populated;
  }, [wedding]);

  // Custom (AI-generated) theme (#60)
  const rsvpTheme = wedding?.theme || "minimal";
  const customTokens = rsvpTheme === "custom" ? sanitizeThemeTokens(wedding?.theme_tokens) : {};
  const hasCustomTheme = isCompleteThemeTokens(customTokens);
  const effectiveTheme = rsvpTheme === "custom" ? (hasCustomTheme ? "custom" : "minimal") : rsvpTheme;
  const customThemeStyle = hasCustomTheme ? themeTokenStyle(customTokens) : null;

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [attending, setAttending] = useState(null);
  const [mealChoice, setMealChoice] = useState("");
  const [dietary, setDietary] = useState("");
  const [relationshipGroup, setRelationshipGroup] = useState("");
  const [friendSubgroup, setFriendSubgroup] = useState("");
  const [wantsToSpeak, setWantsToSpeak] = useState("");
  const [plusOneNames, setPlusOneNames] = useState([]);
  const [closerTo, setCloserTo] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState(""); // "" or { field, text }
  const formRef = useRef(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [tokenLoading, setTokenLoading] = useState(!!urlToken);
  const [configError, setConfigError] = useState(false);

  const [nameQuery, setNameQuery] = useState("");
  const [selectedToken, setSelectedToken] = useState("");
  const activeToken = urlToken || selectedToken;

  const openMode = isOpenMode({ wedding, isDemoMode, activeToken });
  const [pin, setPin] = useState("");
  const rsvpLocked = isRsvpLocked(wedding);

  const [invitedEvents, setInvitedEvents] = useState([]);
  const [attendance, setAttendance] = useState({});
  const [eventMeals, setEventMeals] = useState({});
  const locEvents = localizeEvents(invitedEvents, locale);
  const useSmartForm = locEvents.length > 0;
  const visibleEvents = visibleEventsFor(locEvents, relationshipGroup);
  const plusOneLimit = plusOneLimitFor(wedding?.plus_one_limits, relationshipGroup);
  const speechAsked = asksForSpeech(wedding?.speech_groups, relationshipGroup);
  const allowedPlusOnes = plusOneNames.slice(0, plusOneLimit);

  const bodies = [
    { key: PRIMARY_KEY, name, is_primary: true },
    ...allowedPlusOnes.map((nm, i) => ({ key: `p${i}`, name: nm, is_primary: false })),
  ];

  const setBodyStatus = (bodyKey, eventId, status) => {
    setAttendance((prev) => ({ ...prev, [bodyKey]: { ...(prev[bodyKey] || {}), [eventId]: status } }));
    setError("");
  };
  const setBodyMeal = (bodyKey, eventId, meal) =>
    setEventMeals((prev) => ({ ...prev, [bodyKey]: { ...(prev[bodyKey] || {}), [eventId]: meal } }));

  // The events on offer depend on this, so answers given for another choice are
  // asked again. A first choice keeps them: nothing was answered for another one.
  const changeRelationship = (group) => {
    if (relationshipGroup) {
      setAttendance({});
      setEventMeals({});
    }
    setRelationshipGroup(group);
    setFriendSubgroup("");
    setError("");
  };

  const handlePlusOneCountChange = (n, pruneEvents = false) => {
    setPlusOneNames((prev) => {
      const next = prev.slice(0, n);
      while (next.length < n) next.push("");
      return next;
    });
    if (pruneEvents) {
      const prune = (obj) => {
        const out = { ...obj };
        Object.keys(out).forEach((k) => {
          if (k !== PRIMARY_KEY && Number(k.slice(1)) >= n) delete out[k];
        });
        return out;
      };
      setAttendance(prune);
      setEventMeals(prune);
    }
  };

  const handlePlusOneNameChange = (idx, value) =>
    setPlusOneNames((prev) => prev.map((x, j) => (j === idx ? value : x)));

  const funOptions = !!wedding?.enable_fun_rsvp_options;
  const relationshipOptions = funOptions
    ? [...RELATIONSHIP_OPTIONS, FUN_RELATIONSHIP_OPTION]
    : RELATIONSHIP_OPTIONS;
  const friendSubgroupOptions = funOptions
    ? [...FRIEND_SUBGROUP_OPTIONS, FUN_FRIEND_SUBGROUP_OPTION]
    : FRIEND_SUBGROUP_OPTIONS;

  useEffect(() => {
    if (isDemoMode) return;
    sb.rpc("get_wedding_config", {}).then((rows) => {
      if (Array.isArray(rows) && rows.length) setWedding(rows[0]);
    }).catch(() => { setConfigError(true); });
  }, []);

  useEffect(() => {
    const couple = coupleName(w);
    if (couple) document.title = t("rsvp.docTitle", { couple });
  }, [w, t]);

  useEffect(() => {
    if (!activeToken || isDemoMode) return;
    let cancelled = false;
    sb.rpc("get_guest_by_rsvp_token", { p_token: activeToken })
      .then((rows) => {
        const g = Array.isArray(rows) ? rows[0] : rows;
        if (!g || cancelled) return;
        setName(g.name ?? "");
        setEmail(g.email ?? "");
        setAttending(g.rsvp_status === "confirmed" ? true : g.rsvp_status === "declined" ? false : null);
        setMealChoice(g.meal_choice ?? "");
        setDietary(g.dietary_notes ?? "");
        setRelationshipGroup(g.relationship_group ?? "");
        setFriendSubgroup(g.friend_subgroup ?? "");
        setCloserTo(g.party ?? "");
        setWantsToSpeak(g.wants_to_speak ?? "");
        const pous = Array.isArray(g.plus_one_names) ? g.plus_one_names : [];
        setPlusOneNames(pous);
        setMessage(g.rsvp_message ?? "");
        setInvitedEvents(Array.isArray(g.invited_events) ? g.invited_events : []);
        const hbodies = [
          { key: PRIMARY_KEY, name: g.name ?? "", is_primary: true },
          ...pous.map((nm, i) => ({ key: `p${i}`, name: nm, is_primary: false })),
        ];
        const { attendance: att, meals: ml } = hydrateEventState(g.event_responses, hbodies);
        setAttendance(att);
        setEventMeals(ml);
      })
      .catch(() => {})
      .finally(() => { if (urlToken && !cancelled) setTokenLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeToken]);

  useEffect(() => {
    if (!openMode || !wedding?.enable_smart_rsvp || !wedding?.slug) return;
    let cancelled = false;
    sb.rpc("get_public_events", { p_slug: wedding.slug })
      .then((rows) => { if (!cancelled && Array.isArray(rows)) setInvitedEvents(rows); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [openMode, wedding?.enable_smart_rsvp, wedding?.slug]);

  function selectGuest(guest) {
    setName(guest.name);
    setSelectedToken(guest.rsvp_token);
    setNameQuery(guest.name);
    setError("");
  }

  function clearNameSelection() {
    setName("");
    setSelectedToken("");
    setNameQuery("");
  }

  // Shown at the question it is about ("submit" sits by the button), as the form is
  // longer than a phone screen.
  const fail = (field, key) => setError({ field, text: t(key) });
  const failFromServer = (key) => fail(key === "rsvp.err.pinInvalid" ? "pin" : "submit", key);

  useEffect(() => {
    if (!error || error.field === "submit") return;
    const message = formRef.current?.querySelector(".rsvp-error");
    message?.closest(".rsvp-event-card, .rsvp-field")
      ?.querySelector("input:not([readonly]), button")?.focus({ preventScroll: true });
    message?.scrollIntoView?.({ block: "center" });
  }, [error]);

  const submit = async (e) => {
    e.preventDefault();
    if (rsvpLocked) { fail("submit", "rsvp.err.deadlinePassed"); return; }
    if (!isDemoMode && !activeToken && !openMode) { fail("name", "rsvp.err.nameSelect"); return; }
    if (isDemoMode && !name.trim()) { fail("name", "rsvp.err.nameEnter"); return; }
    if (openMode) {
      if (!cleanName(name)) { fail("name", "rsvp.err.nameEnter"); return; }
      if (!cleanPin(pin)) { fail("pin", "rsvp.err.pinRequired"); return; }
    }
    if (attending === null) { fail("attending", "rsvp.err.attendingSelect"); return; }
    if (attending) {
      if (useSmartForm && !primaryAnsweredAllEvents(attendance, PRIMARY_KEY, visibleEvents)) {
        const unanswered = visibleEvents.find((ev) => !attendance[PRIMARY_KEY]?.[ev.id]);
        fail(`event-${unanswered?.id}`, "rsvp.err.answerAllEvents"); return;
      }
      if (useSmartForm && everyEventDeclined(attendance, bodies, visibleEvents)) {
        fail("events", "rsvp.err.noEventChosen"); return;
      }
    }
    // Optional when declining, but a mistyped one would be dropped without a word.
    if ((attending || email.trim()) && !cleanEmail(email)) { fail("email", "rsvp.err.emailInvalid"); return; }
    setError("");
    setSubmitting(true);

    if (isDemoMode) {
      await new Promise((r) => setTimeout(r, 800));
      setDone(true);
      setSubmitting(false);
      return;
    }

    try {
      let token = activeToken;
      if (openMode) {
        const res = await sb.rpc("register_open_rsvp", {
          p_name: cleanName(name),
          p_pin: cleanPin(pin),
        });
        if (!res?.token) {
          failFromServer(registerResultErrorKey(res?.error));
          return;
        }
        token = res.token;
      }
      if (useSmartForm) {
        await sb.rpc("submit_rsvp_events", {
          p_token:              token,
          p_email:              cleanEmail(email),
          p_message:            cleanNotes(message),
          // null keeps the saved answer when this guest isn't asked
          p_wants_to_speak:     !attending ? "" : speechAsked ? cleanSpeech(wantsToSpeak) : null,
          p_relationship_group: cleanRelationshipGroup(relationshipGroup),
          p_friend_subgroup:    relationshipGroup === "friends" ? cleanFriendSubgroup(friendSubgroup) : "",
          p_party:              cleanParty(closerTo),
          p_plus_one_names:     attending
            ? allowedPlusOnes.map((n) => cleanName(n)).filter(Boolean)
            : [],
          p_event_responses:    attending
            ? buildEventResponses({
                bodies, attendance, meals: eventMeals, events: visibleEvents, dietary: cleanNotes(dietary),
              })
            : declineAllResponses(locEvents, cleanNotes(dietary)),
        });
      } else {
        await sb.rpc("submit_rsvp", {
          p_token:              token,
          p_status:             attending ? "confirmed" : "declined",
          p_meal_choice:        attending ? mealChoice : "",
          p_dietary_notes:      cleanNotes(dietary),
          p_message:            cleanNotes(message),
          p_relationship_group: cleanRelationshipGroup(relationshipGroup),
          p_friend_subgroup:    relationshipGroup === "friends" ? cleanFriendSubgroup(friendSubgroup) : "",
          p_party:              cleanParty(closerTo),
          p_email:              cleanEmail(email),
          // null keeps the saved answer when this guest isn't asked
          p_wants_to_speak:     !attending ? "" : speechAsked ? cleanSpeech(wantsToSpeak) : null,
          p_plus_one_names:     attending
            ? allowedPlusOnes.map((n) => cleanName(n)).filter(Boolean)
            : [],
        });
      }
      setDone(true);
    } catch (err) {
      console.error("[RSVP] submit error:", err);
      failFromServer(openRsvpErrorKey(err?.message));
    } finally {
      setSubmitting(false);
    }
  };

  const primaryConfirmedAny = useSmartForm
    ? attending === true && visibleEvents.some((ev) => attendance[PRIMARY_KEY]?.[ev.id] === "confirmed")
    : attending;

  return (
    <div className="rsvp-wrap" data-theme={effectiveTheme} style={{ position: "relative", ...(customThemeStyle || {}) }}>
      <LanguageSwitcher availableLocales={availableLocales} style={{ position: "absolute", top: 16, right: 16, zIndex: 20 }} />
      <main className="rsvp-card">
        <h1 className="rsvp-logo">
          <span className="rsvp-logo-heart" aria-hidden="true">♡</span>
          <CoupleName wedding={w} fallback={t("rsvp.invited")} />
        </h1>
        {wedding?.wedding_date || wedding?.venue_name ? (
          <div className="rsvp-event-info">
            {[formatDate(wedding.wedding_date, dtLocale), w.venue_name].filter(Boolean).join(" · ")}
          </div>
        ) : null}
        <div className="rsvp-divider" />

        {configError && (
          <div style={{ textAlign: "center", color: "var(--brown)", opacity: 0.8, fontSize: 13, marginBottom: 12 }}>
            {t("rsvp.configError")}
          </div>
        )}

        {tokenLoading ? (
          <div style={{ textAlign: "center", padding: "32px 0" }}>
            <div style={{ fontSize: 40, opacity: 0.65, animation: "rsvp-spin 1.2s linear infinite", display: "inline-block" }}>✦</div>
            <div style={{ marginTop: 12, color: "var(--brown)", opacity: 0.8, fontSize: 13 }}>{t("rsvp.loading")}</div>
          </div>
        ) : done ? (
          <ConfirmationView
            name={cleanName(name)}
            attending={primaryConfirmedAny}
            wedding={w}
            events={locEvents}
            answers={Object.fromEntries(visibleEvents.map((ev) => [ev.id, attendance[PRIMARY_KEY]?.[ev.id]]))}
          />
        ) : rsvpLocked ? (
          <RsvpClosedNotice deadline={wedding?.rsvp_deadline} />
        ) : (
          <form ref={formRef} onSubmit={submit} noValidate>
            {isDemoMode && <div className="demo-badge">{t("rsvp.demoBadge")}</div>}

            <NameSearchField
              isDemoMode={isDemoMode}
              openMode={openMode}
              activeToken={activeToken}
              selectedToken={selectedToken}
              name={name}
              onNameChange={setName}
              nameQuery={nameQuery}
              onNameQueryChange={setNameQuery}
              onSelectGuest={selectGuest}
              onClearSelection={clearNameSelection}
              onClearError={() => setError("")}
              error={error}
            />

            {openMode && (
              <div className="rsvp-field">
                <label className="rsvp-label" htmlFor="rsvp-pin">{t("rsvp.pin.label")}</label>
                <input
                  id="rsvp-pin"
                  className="rsvp-input"
                  placeholder={t("rsvp.pin.placeholder")}
                  value={pin}
                  maxLength={MAX_PIN}
                  autoComplete="off"
                  onChange={(e) => { setPin(e.target.value); setError(""); }}
                />
                <FieldError error={error} field="pin" />
              </div>
            )}

            <div className="rsvp-field">
              <label className="rsvp-label" htmlFor="rsvp-email">{t("rsvp.email.label")}</label>
              <input
                id="rsvp-email"
                className="rsvp-input"
                type="email"
                placeholder={t("rsvp.email.placeholder")}
                value={email}
                onChange={(e) => { setEmail(e.target.value); setError(""); }}
              />
              <FieldError error={error} field="email" />
            </div>

            <div className="rsvp-field">
              <span className="rsvp-label" id="rsvp-attending-label">{t("rsvp.attending.q")}</span>
              <div className="attend-btns" role="group" aria-labelledby="rsvp-attending-label">
                <button
                  type="button"
                  aria-pressed={attending === true}
                  className={`attend-btn yes ${attending === true ? "active" : ""}`}
                  onClick={() => { setAttending(true); setError(""); }}
                >
                  {t("rsvp.attending.yes")}
                </button>
                <button
                  type="button"
                  aria-pressed={attending === false}
                  className={`attend-btn no ${attending === false ? "active" : ""}`}
                  onClick={() => { setAttending(false); setError(""); }}
                >
                  {t("rsvp.attending.no")}
                </button>
              </div>
              <FieldError error={error} field="attending" />
            </div>

            <div className="rsvp-field">
              <label className="rsvp-label" htmlFor="rsvp-rel">{t("rsvp.rel.q")}</label>
              <select
                id="rsvp-rel"
                className="rsvp-input"
                value={relationshipGroup}
                onChange={(e) => changeRelationship(e.target.value)}
              >
                <option value="">{t("common.selectOne")}</option>
                {relationshipOptions.map((o) => (
                  <option key={o.value} value={o.value}>{t(o.labelKey)}</option>
                ))}
              </select>
            </div>

            {relationshipGroup === "friends" && (
              <div className="rsvp-field">
                <label className="rsvp-label" htmlFor="rsvp-friend">{t("rsvp.friend.q")}</label>
                <select
                  id="rsvp-friend"
                  className="rsvp-input"
                  value={friendSubgroup}
                  onChange={(e) => setFriendSubgroup(e.target.value)}
                >
                  <option value="">{t("common.selectOne")}</option>
                  {friendSubgroupOptions.map((o) => (
                    <option key={o.value} value={o.value}>{t(o.labelKey)}</option>
                  ))}
                </select>
              </div>
            )}

            {primaryConfirmedAny && (
              <div className="rsvp-field">
                <span className="rsvp-label" id="rsvp-closer-label">{t("rsvp.closerTo")}</span>
                <div className="attend-btns" role="group" aria-labelledby="rsvp-closer-label">
                  {partyOrder(w).map((side) => (
                    <button
                      key={side}
                      type="button"
                      aria-pressed={closerTo === side}
                      className={`attend-btn yes ${closerTo === side ? "active" : ""}`}
                      onClick={() => setCloserTo(closerTo === side ? "" : side)}
                    >
                      {(side === "bride" ? w?.bride_name : w?.groom_name)
                        || t(`rsvp.side.${side}Fallback`)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {useSmartForm && attending === true && (
              <SmartEventsSection
                plusOneLimit={plusOneLimit}
                plusOneNames={allowedPlusOnes}
                onPlusOneCountChange={(n) => handlePlusOneCountChange(n, true)}
                onPlusOneNameChange={handlePlusOneNameChange}
                visibleEvents={visibleEvents}
                bodies={bodies}
                attendance={attendance}
                error={error}
                eventMeals={eventMeals}
                onBodyStatusChange={setBodyStatus}
                onBodyMealChange={setBodyMeal}
                dietary={dietary}
                onDietaryChange={setDietary}
                speechAsked={speechAsked}
                wantsToSpeak={wantsToSpeak}
                onWantsToSpeakChange={setWantsToSpeak}
                wedding={w}
                dtLocale={dtLocale}
              />
            )}

            {!useSmartForm && (
              <LegacyAttendanceSection
                attending={attending}
                mealChoice={mealChoice}
                onMealChoiceChange={setMealChoice}
                dietary={dietary}
                onDietaryChange={setDietary}
                speechAsked={speechAsked}
                wantsToSpeak={wantsToSpeak}
                onWantsToSpeakChange={setWantsToSpeak}
                plusOneLimit={plusOneLimit}
                plusOneNames={allowedPlusOnes}
                onPlusOneCountChange={(n) => handlePlusOneCountChange(n, false)}
                onPlusOneNameChange={handlePlusOneNameChange}
                wedding={w}
              />
            )}

            <div className="rsvp-field">
              <label className="rsvp-label" htmlFor="rsvp-message">
                {t("rsvp.message.label")}
                <span style={{ opacity: 0.8, fontWeight: 400, marginLeft: 4 }}>{t("common.optional")}</span>
              </label>
              <textarea
                id="rsvp-message"
                className="rsvp-input"
                placeholder={t("rsvp.message.placeholder")}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </div>

            <div className="rsvp-submit-wrap">
              <FieldError error={error} field="submit" />
              <button type="submit" className="rsvp-submit" disabled={submitting}>
                {submitting ? t("rsvp.submitting") : t("rsvp.submit")}
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
