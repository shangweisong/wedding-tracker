import { useLocale } from "../i18n/index.jsx";
import FieldError from "./FieldError.jsx";
import { mealOptions } from "../lib/mealOptions.js";
import { formatEventTime, mealLabel } from "./rsvpFormat.js";

function GuestNoticesBlock({ wedding }) {
  const { t } = useLocale();
  if (!wedding?.parking_notice && !wedding?.smoking_notice && !wedding?.extra_notice) return null;
  return (
    <div className="rsvp-field">
      <span className="rsvp-label">{t("rsvp.notes.title")}</span>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {wedding?.parking_notice && (
          <div style={{ fontSize: 14, lineHeight: 1.5, padding: "10px 12px", borderRadius: 10, background: "rgba(0,0,0,0.04)" }}>
            <strong>{t("rsvp.notes.parking")}</strong> {wedding.parking_notice}
          </div>
        )}
        {wedding?.smoking_notice && (
          <div style={{ fontSize: 14, lineHeight: 1.5, padding: "10px 12px", borderRadius: 10, background: "rgba(0,0,0,0.04)" }}>
            <strong>{t("rsvp.notes.smoking")}</strong> {wedding.smoking_notice}
          </div>
        )}
        {wedding?.extra_notice && (
          <div style={{ fontSize: 14, lineHeight: 1.5, padding: "10px 12px", borderRadius: 10, background: "rgba(0,0,0,0.04)" }}>
            {wedding.extra_notice}
          </div>
        )}
      </div>
    </div>
  );
}

function SpeechToggleField({ wantsToSpeak, onChange }) {
  const { t } = useLocale();
  return (
    <div className="rsvp-field">
      <span className="rsvp-label" id="rsvp-speech-label">{t("rsvp.speech.q")}</span>
      <div className="attend-btns" role="group" aria-labelledby="rsvp-speech-label">
        <button
          type="button"
          aria-pressed={wantsToSpeak === "yes"}
          className={`attend-btn yes ${wantsToSpeak === "yes" ? "active" : ""}`}
          onClick={() => onChange(wantsToSpeak === "yes" ? "" : "yes")}
        >
          {t("rsvp.speech.yes")}
        </button>
        <button
          type="button"
          aria-pressed={wantsToSpeak === "no"}
          className={`attend-btn no ${wantsToSpeak === "no" ? "active" : ""}`}
          onClick={() => onChange(wantsToSpeak === "no" ? "" : "no")}
        >
          {t("rsvp.speech.no")}
        </button>
      </div>
    </div>
  );
}

export function SmartEventsSection({
  plusOneLimit,
  plusOneNames,
  onPlusOneCountChange,
  onPlusOneNameChange,
  visibleEvents,
  bodies,
  attendance,
  error,
  eventMeals,
  onBodyStatusChange,
  onBodyMealChange,
  dietary,
  onDietaryChange,
  speechAsked,
  wantsToSpeak,
  onWantsToSpeakChange,
  wedding,
  dtLocale,
}) {
  const { t } = useLocale();
  return (
    <>
      {plusOneLimit > 0 && (
        <div className="rsvp-field">
          <label className="rsvp-label" htmlFor="rsvp-party-plus">{t("rsvp.plus.q")}</label>
          <select
            id="rsvp-party-plus"
            className="rsvp-input"
            value={plusOneNames.length}
            onChange={(e) => onPlusOneCountChange(Number(e.target.value))}
          >
            {Array.from({ length: plusOneLimit + 1 }, (_, n) => n).map((n) => (
              <option key={n} value={n}>
                {n === 0 ? t("rsvp.plus.justMe") : t(n === 1 ? "rsvp.plus.more_one" : "rsvp.plus.more_other", { n })}
              </option>
            ))}
          </select>
          {plusOneNames.map((nm, i) => (
            <input
              key={i}
              className="rsvp-input"
              style={{ marginTop: 8 }}
              placeholder={t("rsvp.plus.namePlaceholder", { i: i + 1 })}
              value={nm}
              onChange={(e) => onPlusOneNameChange(i, e.target.value)}
            />
          ))}
        </div>
      )}

      {visibleEvents.length > 0 && (
        <div className="rsvp-field">
          <span className="rsvp-label">{t("rsvp.smart.title")}</span>
          <div style={{ fontSize: 12, color: "var(--brown)", opacity: 0.8, margin: "2px 0 10px" }}>
            {t("rsvp.smart.hint")}
          </div>
          <FieldError error={error} field="events" />
          {visibleEvents.map((ev) => (
            <div key={ev.id} className="rsvp-event-card">
              <div className="rsvp-event-hd">
                <span className="rsvp-event-name">{ev.name}</span>
                {ev.start_time && <span className="rsvp-event-time">{formatEventTime(ev.start_time, dtLocale)}</span>}
              </div>
              {ev.location && <div className="rsvp-event-loc">📍 {ev.location}</div>}
              {bodies.filter((b) => b.is_primary || b.name.trim()).map((body) => {
                const st = attendance[body.key]?.[ev.id];
                return (
                  <div key={body.key} className="rsvp-body-row">
                    <span className="rsvp-body-name">{body.is_primary ? t("rsvp.smart.you") : body.name}</span>
                    <div className="rsvp-yn" role="group" aria-label={`${ev.name}, ${body.is_primary ? t("rsvp.smart.you") : body.name}`}>
                      <button
                        type="button"
                        aria-pressed={st === "confirmed"}
                        className={`rsvp-yn-btn yes ${st === "confirmed" ? "active" : ""}`}
                        onClick={() => onBodyStatusChange(body.key, ev.id, "confirmed")}
                      >
                        {t("rsvp.attending.yes")}
                      </button>
                      <button
                        type="button"
                        aria-pressed={st === "declined"}
                        className={`rsvp-yn-btn no ${st === "declined" ? "active" : ""}`}
                        onClick={() => onBodyStatusChange(body.key, ev.id, "declined")}
                      >
                        {t("rsvp.attending.no")}
                      </button>
                    </div>
                    {ev.requires_meal && st === "confirmed" && (
                      <select
                        className="rsvp-input rsvp-body-meal"
                        aria-label={t("rsvp.meal.label")}
                        value={eventMeals[body.key]?.[ev.id] || ""}
                        onChange={(e) => onBodyMealChange(body.key, ev.id, e.target.value)}
                      >
                        <option value="">{t("rsvp.meal.label")}</option>
                        {mealOptions(wedding?.meal_options, eventMeals[body.key]?.[ev.id]).map((meal) => (
                          <option key={meal} value={meal}>{mealLabel(meal, t)}</option>
                        ))}
                      </select>
                    )}
                  </div>
                );
              })}
              <FieldError error={error} field={`event-${ev.id}`} />
            </div>
          ))}
        </div>
      )}

      <div className="rsvp-field">
        <label className="rsvp-label" htmlFor="rsvp-party-dietary">
          {t("rsvp.dietary.label")}
          <span style={{ opacity: 0.8, fontWeight: 400, marginLeft: 4 }}>{t("common.optional")}</span>
        </label>
        <input
          id="rsvp-party-dietary"
          className="rsvp-input"
          placeholder={t("rsvp.dietary.placeholder")}
          value={dietary}
          onChange={(e) => onDietaryChange(e.target.value)}
        />
      </div>

      {speechAsked && <SpeechToggleField wantsToSpeak={wantsToSpeak} onChange={onWantsToSpeakChange} />}
      <GuestNoticesBlock wedding={wedding} />
    </>
  );
}

export function LegacyAttendanceSection({
  attending,
  mealChoice,
  onMealChoiceChange,
  dietary,
  onDietaryChange,
  speechAsked,
  wantsToSpeak,
  onWantsToSpeakChange,
  plusOneLimit,
  plusOneNames,
  onPlusOneCountChange,
  onPlusOneNameChange,
  wedding,
}) {
  const { t } = useLocale();
  return (
    <div className={`rsvp-collapse${attending === true ? " open" : ""}`}>
      <div className="rsvp-collapse-inner">
        <div className="rsvp-field" style={{ paddingTop: 4 }}>
          <span className="rsvp-label" id="rsvp-meal-label">{t("rsvp.meal.label")}</span>
          <div className="meal-opts" role="radiogroup" aria-labelledby="rsvp-meal-label">
            {mealOptions(wedding?.meal_options, mealChoice).map((meal) => (
              <button
                key={meal}
                type="button"
                role="radio"
                aria-checked={mealChoice === meal}
                className={`meal-opt ${mealChoice === meal ? "active" : ""}`}
                onClick={() => onMealChoiceChange(meal)}
              >
                <span className="meal-radio" aria-hidden="true">
                  {mealChoice === meal && <span className="meal-radio-dot" />}
                </span>
                {mealLabel(meal, t)}
              </button>
            ))}
          </div>
        </div>

        <div className="rsvp-field">
          <label className="rsvp-label" htmlFor="rsvp-party-dietary">
            {t("rsvp.dietary.label")}
            <span style={{ opacity: 0.8, fontWeight: 400, marginLeft: 4 }}>{t("common.optional")}</span>
          </label>
          <input
            id="rsvp-party-dietary"
            className="rsvp-input"
            placeholder={t("rsvp.dietary.placeholder")}
            value={dietary}
            onChange={(e) => onDietaryChange(e.target.value)}
          />
        </div>

        {speechAsked && <SpeechToggleField wantsToSpeak={wantsToSpeak} onChange={onWantsToSpeakChange} />}

        {plusOneLimit > 0 && (
          <div className="rsvp-field">
            <label className="rsvp-label" htmlFor="rsvp-party-plus">{t("rsvp.plus.q")}</label>
            <select
              id="rsvp-party-plus"
              className="rsvp-input"
              value={plusOneNames.length}
              onChange={(e) => onPlusOneCountChange(Number(e.target.value))}
            >
              {Array.from({ length: plusOneLimit + 1 }, (_, n) => n).map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? t("rsvp.plus.justMe") : t(n === 1 ? "rsvp.plus.more_one" : "rsvp.plus.more_other", { n })}
                </option>
              ))}
            </select>
            {plusOneNames.map((nm, i) => (
              <input
                key={i}
                className="rsvp-input"
                style={{ marginTop: 8 }}
                placeholder={t("rsvp.plus.namePlaceholder", { i: i + 1 })}
                value={nm}
                onChange={(e) => onPlusOneNameChange(i, e.target.value)}
              />
            ))}
            {plusOneNames.length > 0 && (
              <div style={{ marginTop: 8, fontSize: 13, lineHeight: 1.5, padding: "10px 12px", borderRadius: 10, background: "rgba(212,160,80,0.14)", color: "#7a5c1e" }}>
                {t("rsvp.plus.disclaimer")}
              </div>
            )}
          </div>
        )}

        <GuestNoticesBlock wedding={wedding} />
      </div>
    </div>
  );
}
