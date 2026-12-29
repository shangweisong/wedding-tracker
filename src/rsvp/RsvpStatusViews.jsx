import { Link } from "react-router-dom";
import { useLocale } from "../i18n/index.jsx";
import { localizeWedding } from "../i18n/content.js";
import { coupleName } from "../lib/coupleName.js";
import { showsGiftLink } from "../lib/giftLink.js";
import { publishedWeddingPath } from "../lib/invite.js";
import { isDemoMode } from "../lib/supabase.js";
import { calendarLinks } from "./buildIcs.js";
import { formatDate } from "./rsvpFormat.js";
import { Heart, EnvelopeSimple, LockSimple } from "@phosphor-icons/react";

export function ConfirmationView({ name, attending, wedding, events, answers }) {
  const { t, locale } = useLocale();
  const dtLocale = locale === "zh-TW" ? "zh-TW" : "en-GB";
  const lw = localizeWedding(wedding, locale);
  const couple = coupleName(lw, { fallback: t("rsvp.confirm.coupleFallback") });
  const date = wedding?.wedding_date ? formatDate(wedding.wedding_date, dtLocale) : null;
  const venue = wedding?.venue_name || null;
  // Guests who scanned the RSVP code first may not have seen the wedding page. The
  // link leaves out their RSVP token, so passing it on never shares their answers.
  const sitePath = publishedWeddingPath(wedding);
  const calendar = attending
    ? calendarLinks(wedding, { fallbackSummary: t("rsvp.confirm.eventTitleFallback"), events, answers, demo: isDemoMode })
    : null;

  return (
    <div className="rsvp-confirm">
      <div className="rsvp-confirm-heart">
        {attending
          ? <Heart size={56} color="var(--gold)" weight="light" />
          : <EnvelopeSimple size={56} color="var(--brown)" weight="light" />}
      </div>
      <div className="rsvp-confirm-title">
        {attending ? t("rsvp.confirm.seeYou") : t("rsvp.confirm.miss")}
      </div>
      <div className="rsvp-confirm-name">{name}</div>
      <div className="rsvp-confirm-msg">
        {attending
          ? t("rsvp.confirm.yesMsg", { couple })
          : t("rsvp.confirm.noMsg", { couple })}
      </div>
      {attending && (date || venue) && (
        <div className="rsvp-confirm-details">
          {date && <div className="rsvp-confirm-detail-row">📅 {date}</div>}
          {venue && <div className="rsvp-confirm-detail-row">📍 {venue}</div>}
        </div>
      )}
      {calendar && (
        <div className="rsvp-confirm-cal">
          <div>📅 {t("rsvp.confirm.addToCalendar")}</div>
          <div className="rsvp-confirm-cal-links">
            <a href={calendar.file} download={isDemoMode ? "wedding.ics" : undefined}>Apple / Outlook</a>
            <a href={calendar.google} target="_blank" rel="noopener noreferrer">Google</a>
          </div>
        </div>
      )}
      {sitePath && (
        <a className="rsvp-confirm-site" href={sitePath}>{t("rsvp.confirm.visitSite")}</a>
      )}
      {showsGiftLink() && (
        <Link className="rsvp-confirm-gift" to="/pay" state={{ back: sitePath }}>{t("common.sendGift")}</Link>
      )}
    </div>
  );
}

// #179: shown INSTEAD of the form once the couple's deadline has passed, so
// there is no disabled form to work around and nothing to dismiss.
export function RsvpClosedNotice({ deadline }) {
  const { t, locale } = useLocale();
  const dtLocale = locale === "zh-TW" ? "zh-TW" : "en-GB";
  const date = deadline ? formatDate(deadline, dtLocale) : null;
  return (
    <div className="rsvp-confirm">
      <div className="rsvp-confirm-heart">
        <LockSimple size={56} color="var(--brown)" weight="light" />
      </div>
      <div className="rsvp-confirm-title">{t("rsvp.closed.title")}</div>
      {date && <div className="rsvp-confirm-msg">{t("rsvp.closed.body", { date })}</div>}
      <div className="rsvp-confirm-msg" style={{ marginTop: date ? 12 : 0 }}>
        {t("rsvp.closed.contact")}
      </div>
    </div>
  );
}
