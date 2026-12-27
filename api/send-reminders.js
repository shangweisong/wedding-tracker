import { supabaseAdmin } from "./_lib/supabaseAdmin.js";
import { sendEmail, getFromAddress, missingEmailEnvVars } from "./_lib/emailProvider.js";
import { escapeHtml } from "./_lib/escapeHtml.js";
import { secureCompare } from "./_lib/secureCompare.js";
import { weddingAsAttended, preloadAttendedContext } from "./_lib/attendedWedding.js";
import { selectDueReminders, computeDueDate } from "../src/lib/checklistUtils.js";
import { localDateISO } from "../src/lib/budgetUtils.js";
import { isRsvpLocked } from "../src/lib/rsvpDeadline.js";
import { coupleName } from "../src/lib/coupleName.js";

const DAY_MS = 24 * 60 * 60 * 1000;

function daysUntil(dateStr) {
  const today = new Date(new Date().toISOString().slice(0, 10));
  const wedding = new Date(dateStr);
  return Math.round((wedding - today) / DAY_MS);
}

function formatDate(dateStr) {
  if (!dateStr) return "";
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
  }).format(new Date(dateStr));
}

function formatTime(timeStr) {
  if (!timeStr) return "";
  const [h, m] = timeStr.split(":");
  const hour = parseInt(h, 10);
  const suffix = hour >= 12 ? "PM" : "AM";
  const display = hour % 12 || 12;
  return `${display}:${m} ${suffix}`;
}

function mapsUrl(address) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

// Vercel Cron target (see vercel.json `crons`), runs daily. Two independent jobs:
//
// 1. Guest RSVP reminders — confirmed guests get a warm 90-day heads-up, then a
//    practical 30-day logistics email with schedule, venue, dress code, and
//    directions. Deduped via guests.last_reminder_sent_at (90-day) and
//    second_reminder_sent_at (30-day).
// 2. Checklist reminder digest (#113) — one email to HOST_EMAIL listing every
//    checklist task with a reminder firing today (per-task `reminders` config in
//    weddings.checklist, offsets relative to the task's due date). Deduped via
//    the checklist_reminder_log table (0018) so a re-run never re-sends; skipped
//    with a reason when HOST_EMAIL is unset.
//
// A missing wedding date only skips the guest job — pinned exact-date checklist
// tasks (#110) are meaningful before the wedding date is configured, so the
// digest still runs.
//
// Each job is isolated: a failure in one is reported in the response JSON and
// does not block the other.
//
// Local testing: pass ?override_days=<n> to simulate any days-out value without
// touching the DB wedding date (checklist "today" becomes wedding_date - n days
// so one call exercises both jobs coherently). Ignored in production.
export default async function handler(req, res) {
  // CRON_SECRET is mandatory — fail loudly if missing so misconfiguration is
  // obvious rather than silently leaving the endpoint open. Auth runs before the
  // email-env check so unauthenticated callers learn nothing about config state.
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return res.status(500).json({ error: "CRON_SECRET env var is not set" });
  }
  if (!secureCompare(req.headers.authorization, `Bearer ${cronSecret}`)) {
    return res.status(401).json({ error: "unauthorized" });
  }

  const missing = missingEmailEnvVars();
  if (missing.length > 0) {
    console.error("[send-reminders] missing env vars:", missing.join(", "));
    return res.status(500).json({ error: "email sending is not configured" });
  }

  const supabase = supabaseAdmin();
  // maybeSingle (not single): zero rows is a legitimate "not set up yet" state,
  // not an error. That keeps `weddingError` meaning a genuine query failure.
  const { data: wedding, error: weddingError } = await supabase
    .from("weddings")
    .select("bride_name, groom_name, name_order, wedding_date, venue_name, venue_address, dress_code, tea_ceremony_time, ceremony_time, dinner_time, hero_image_url, getting_there, slug, is_published, checklist, rsvp_deadline, lock_rsvp_after_deadline, wedding_timezone, enable_smart_rsvp")
    .limit(1)
    .maybeSingle();
  // A query failure (e.g. migrations not applied, so name_order doesn't exist)
  // must NOT be reported as "not configured yet" — a 200 there would silently
  // stop every reminder and hide the real cause from the cron log.
  if (weddingError) {
    console.error("[send-reminders] wedding lookup failed:", weddingError.message || weddingError);
    return res.status(500).json({ error: "could not load wedding config" });
  }
  if (!wedding) return res.status(200).json({ sent: 0, checklistSent: 0, reason: "wedding not configured yet" });

  // Allow days override for local testing (ignored in production).
  const overridden = process.env.NODE_ENV !== "production" && req.query?.override_days !== undefined;
  const days = overridden
    ? parseInt(req.query.override_days, 10)
    : wedding.wedding_date ? daysUntil(wedding.wedding_date) : null;
  // Checklist "today": real runs use the actual date; an override simulates the
  // matching day (wedding date minus N days) so both jobs see the same clock.
  // localDateISO (not toISOString) keeps "today" on the same local-day basis as
  // computeDueDate/selectDueReminders — toISOString is the UTC calendar day and
  // can differ near midnight on non-UTC servers. Without a wedding date the
  // override has nothing to anchor on, so fall back to the real today.
  const todayISO = (overridden ? computeDueDate(wedding.wedding_date, -days) : null) ?? localDateISO();

  let fromAddress;
  try {
    fromAddress = getFromAddress();
  } catch (e) {
    console.error("[send-reminders] from-address error:", e?.message || e);
    return res.status(500).json({ error: "email sending is not configured" });
  }

  const coupleNames = coupleName(wedding, { fallback: "Our Wedding" });
  const siteUrl = (process.env.SITE_URL || "").replace(/\/$/, "");

  // The two jobs are independent: run both, report each outcome; one failing
  // must not block the other.
  let guestResult;
  try {
    guestResult = await sendGuestReminders({ supabase, wedding, days, fromAddress, coupleNames, siteUrl });
  } catch (e) {
    guestResult = { sent: 0, error: e.message };
  }

  let checklistResult;
  try {
    checklistResult = await sendChecklistDigest({ supabase, wedding, todayISO, fromAddress, coupleNames });
  } catch (e) {
    checklistResult = { sent: 0, error: e.message };
  }

  return res.status(200).json({
    sent: guestResult.sent,
    checklistSent: checklistResult.sent,
    ...(guestResult.reason ? { guestReason: guestResult.reason } : {}),
    ...(guestResult.error ? { guestError: guestResult.error } : {}),
    ...(checklistResult.reason ? { checklistReason: checklistResult.reason } : {}),
    ...(checklistResult.error ? { checklistError: checklistResult.error } : {}),
  });
}

// ── Job 1: guest RSVP reminders ───────────────────────────────────────────────

async function sendGuestReminders({ supabase, wedding, days, fromAddress, coupleNames, siteUrl }) {
  // Guest reminders are keyed off days-until-wedding; without a wedding date
  // (days === null) there is nothing to count down to.
  if (!wedding.wedding_date || days === null) return { sent: 0, reason: "wedding date not set" };
  if (days <= 0) return { sent: 0, reason: "wedding date has passed" };
  if (days > 90) return { sent: 0, reason: "more than 90 days out" };

  const { data: guests, error } = await supabase
    .from("guests")
    .select("id, name, email, rsvp_status, relationship_group, rsvp_token, last_reminder_sent_at, second_reminder_sent_at")
    .eq("rsvp_status", "confirmed")
    .neq("email", "");

  if (error) return { sent: 0, error: error.message };

  const weddingPageUrl = siteUrl && wedding.slug && wedding.is_published
    ? `${siteUrl}/wedding/${wedding.slug}`
    : "";
  const rsvpClosed = isRsvpLocked(wedding);

  // Classify each eligible guest up front so we can preload smart-RSVP event
  // rows once for all 30-day recipients instead of querying per guest.
  const queue = [];
  for (const guest of guests) {
    // Within 30 days: go straight to the practical 30-day logistics email even
    // for late RSVPs who never received the 90-day email (skipping the stale
    // "90 days to go" subject).
    const isSecondReminder = days <= 30 && !guest.second_reminder_sent_at;
    const isFirstReminder = !isSecondReminder && days > 30 && days <= 90 && !guest.last_reminder_sent_at;
    if (isFirstReminder || isSecondReminder) {
      queue.push({ guest, isFirstReminder, isSecondReminder });
    }
  }

  const secondIds = queue.filter((q) => q.isSecondReminder).map((q) => q.guest.id);
  const attendedCtx = secondIds.length
    ? await preloadAttendedContext(supabase, wedding, secondIds)
    : null;

  let sentCount = 0;
  for (const { guest, isFirstReminder } of queue) {
    // #179: these go to CONFIRMED guests (logistics, not RSVP chasing), so the
    // mail still sends — but once the deadline lock is past, /rsvp answers this
    // token with a closed notice, so drop the "Changed your plans?" button
    // rather than link guests to a dead end. Blank rsvpUrl is the signal
    // secondReminderHtml already keys off.
    const rsvpUrl = !rsvpClosed && siteUrl && guest.rsvp_token
      ? `${siteUrl}/rsvp?token=${guest.rsvp_token}`
      : "";

    const subject = isFirstReminder
      ? `90 days to go — we can't wait to celebrate with you!`
      : `One month to go — everything you need for our wedding`;

    const html = isFirstReminder
      ? firstReminderHtml({ guest, wedding, coupleNames, weddingPageUrl })
      : secondReminderHtml({
          guest,
          wedding: await weddingAsAttended(supabase, wedding, guest, attendedCtx),
          coupleNames,
          rsvpUrl,
        });

    await sendEmail({ from: coupleNames, fromAddress, to: guest.email, subject, html });

    // Stamp immediately after each send so a mid-batch SMTP error or function
    // timeout never leaves already-emailed guests unstamped for the next run.
    const now = new Date().toISOString();
    const patch = isFirstReminder
      ? { last_reminder_sent_at: now }
      : { last_reminder_sent_at: guest.last_reminder_sent_at || now, second_reminder_sent_at: now };
    await supabase.from("guests").update(patch).eq("id", guest.id);
    sentCount++;
  }

  return { sent: sentCount };
}

// ── Job 2: checklist reminder digest (#113) ───────────────────────────────────

async function sendChecklistDigest({ supabase, wedding, todayISO, fromAddress, coupleNames }) {
  const hostEmail = process.env.HOST_EMAIL;
  if (!hostEmail) return { sent: 0, reason: "HOST_EMAIL not set" };

  const checklist = Array.isArray(wedding.checklist) ? wedding.checklist : [];
  if (checklist.length === 0) return { sent: 0, reason: "no checklist" };

  const { data: logRows, error } = await supabase
    .from("checklist_reminder_log")
    .select("task_id, reminder_id");
  if (error) return { sent: 0, error: error.message };

  const sentKeys = new Set((logRows || []).map((r) => `${r.task_id}:${r.reminder_id}`));
  const entries = selectDueReminders(checklist, wedding.wedding_date, sentKeys, todayISO);
  if (entries.length === 0) return { sent: 0 };

  // Several reminders on one task can fire the same day (e.g. a catch-up plus
  // an on-due-date one) — the digest lists each task once; the log still
  // records every fired reminder.
  const uniqueTasks = [...new Map(entries.map((e) => [e.task.id, e])).values()];

  const subject = uniqueTasks.length === 1
    ? `Checklist reminder — 1 task needs attention`
    : `Checklist reminders — ${uniqueTasks.length} tasks need attention`;

  // Send first, then log: a failed log insert repeats the digest tomorrow
  // (annoying), whereas log-then-send would silently lose reminders on a send
  // failure — the exact miss this feature exists to prevent. The composite-PK
  // upsert with ignoreDuplicates makes the retry insert idempotent.
  await sendEmail({
    from: coupleNames,
    fromAddress,
    to: hostEmail,
    subject,
    html: checklistDigestHtml({ entries: uniqueTasks, coupleNames, wedding, todayISO }),
  });

  const rows = entries.map(({ task, reminder }) => ({ task_id: task.id, reminder_id: reminder.id }));
  const { error: logError } = await supabase
    .from("checklist_reminder_log")
    .upsert(rows, { onConflict: "task_id,reminder_id", ignoreDuplicates: true });
  if (logError) return { sent: entries.length, error: `reminder log insert failed: ${logError.message}` };

  return { sent: entries.length };
}

function heroRow(heroImageUrl, coupleNames) {
  if (!heroImageUrl) return "";
  return `<tr><td style="padding:0;line-height:0;">
    <img src="${escapeHtml(heroImageUrl)}" alt="${escapeHtml(coupleNames)}" width="520"
      style="display:block;width:100%;max-width:520px;height:auto;" />
  </td></tr>`;
}

function firstReminderHtml({ guest, wedding, coupleNames, weddingPageUrl }) {
  const weddingPageButton = weddingPageUrl
    ? `<p style="margin:24px 0 0;">
         <a href="${escapeHtml(weddingPageUrl)}"
            style="display:inline-block;padding:16px 36px;background:#c9a97a;color:#fff;
                   font-family:Georgia,serif;font-size:16px;text-decoration:none;border-radius:2px;
                   letter-spacing:0.04em;">
           View Wedding Details
         </a>
       </p>`
    : "";

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f9f6f1;font-family:Georgia,'Times New Roman',serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9f6f1;">
    <tr><td align="center" style="padding:32px 16px;">
      <table width="520" cellpadding="0" cellspacing="0"
        style="max-width:520px;width:100%;background:#fffdf9;border-radius:4px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.08);">
        ${heroRow(wedding.hero_image_url, coupleNames)}
        <tr><td style="padding:40px 40px 32px;">
          <p style="margin:0 0 6px;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#9c836a;font-family:Georgia,serif;">
            ${escapeHtml(coupleNames)}
          </p>
          <h1 style="margin:0 0 20px;font-size:24px;font-weight:normal;line-height:1.4;color:#3d2e22;font-family:Georgia,serif;">
            90 days to go, ${escapeHtml(guest.name)} —<br>we're so excited to see you!
          </h1>
          <p style="margin:0 0 20px;font-size:15px;line-height:1.8;color:#5c4a39;font-family:Georgia,serif;">
            Can you believe it's almost time? We're counting down the days and
            couldn't be more thrilled to have you there to share this moment with us.
          </p>
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr><td style="background:#f9f5ef;border-left:3px solid #c9a97a;padding:16px 20px;border-radius:2px;">
              <p style="margin:0;font-size:14px;line-height:1.85;color:#3d2e22;font-family:Georgia,serif;">
                <strong>${formatDate(wedding.wedding_date)}</strong><br>
                ${escapeHtml(wedding.venue_name)}${wedding.dress_code ? `<br><em>Dress code: ${escapeHtml(wedding.dress_code)}</em>` : ""}
              </p>
            </td></tr>
          </table>
          ${weddingPageButton}
          <p style="margin:28px 0 0;font-size:13px;line-height:1.7;color:#9c836a;font-family:Georgia,serif;font-style:italic;">
            Full schedule and details will be in your next reminder — one month out.
          </p>
        </td></tr>
        <tr><td style="padding:16px 40px;background:#f2ede6;border-top:1px solid #e8e0d5;">
          <p style="margin:0;font-size:12px;color:#a89380;text-align:center;font-family:Georgia,serif;font-style:italic;">
            With love, ${escapeHtml(coupleNames)}
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

function secondReminderHtml({ guest, wedding, coupleNames, rsvpUrl }) {
  const scheduleRow = (label, time) => (time
    ? `<tr>
        <td style="padding:6px 0;font-size:14px;color:#9c836a;font-family:Georgia,serif;white-space:nowrap;padding-right:16px;">${label}</td>
        <td style="padding:6px 0;font-size:14px;color:#3d2e22;font-family:Georgia,serif;">${formatTime(time)}</td>
      </tr>`
    : "");

  const schedule = `
    <table cellpadding="0" cellspacing="0" style="width:100%;">
      ${scheduleRow("Tea Ceremony", wedding.tea_ceremony_time)}
      ${scheduleRow("Solemnisation", wedding.ceremony_time)}
      ${scheduleRow("Meal", wedding.dinner_time)}
    </table>`;

  const mapsButton = wedding.venue_address
    ? `<a href="${escapeHtml(mapsUrl(wedding.venue_address))}"
          style="display:inline-block;margin-top:12px;padding:8px 18px;border:1px solid #c9a97a;
                 color:#9c836a;font-family:Georgia,serif;font-size:13px;text-decoration:none;
                 border-radius:2px;letter-spacing:0.04em;">
         Get Directions
       </a>`
    : "";

  const gettingThere = wedding.getting_there
    ? `<tr><td style="padding:24px 40px 0;">
         <p style="margin:0 0 8px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#9c836a;font-family:Georgia,serif;">Getting There</p>
         <p style="margin:0;font-size:14px;line-height:1.75;color:#5c4a39;font-family:Georgia,serif;white-space:pre-line;">${escapeHtml(wedding.getting_there)}</p>
       </td></tr>`
    : "";

  const updateRsvp = rsvpUrl
    ? `<tr><td style="padding:24px 40px 0;">
         <p style="margin:0 0 10px;font-size:13px;color:#9c836a;font-family:Georgia,serif;">
           Changed your plans?
         </p>
         <a href="${escapeHtml(rsvpUrl)}"
            style="display:inline-block;padding:10px 24px;border:1px solid #c9a97a;color:#9c836a;
                   font-family:Georgia,serif;font-size:13px;text-decoration:none;border-radius:2px;
                   letter-spacing:0.04em;">
           Update RSVP
         </a>
       </td></tr>`
    : "";

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f9f6f1;font-family:Georgia,'Times New Roman',serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9f6f1;">
    <tr><td align="center" style="padding:32px 16px;">
      <table width="520" cellpadding="0" cellspacing="0"
        style="max-width:520px;width:100%;background:#fffdf9;border-radius:4px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.08);">
        ${heroRow(wedding.hero_image_url, coupleNames)}
        <tr><td style="padding:40px 40px 8px;">
          <p style="margin:0 0 6px;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#9c836a;font-family:Georgia,serif;">
            ${escapeHtml(coupleNames)}
          </p>
          <h1 style="margin:0 0 16px;font-size:24px;font-weight:normal;line-height:1.4;color:#3d2e22;font-family:Georgia,serif;">
            One month to go, ${escapeHtml(guest.name)}!<br>Here's everything you need.
          </h1>
          <p style="margin:0;font-size:15px;line-height:1.8;color:#5c4a39;font-family:Georgia,serif;">
            It's almost here — and we're beyond excited to celebrate with you.
            Everything you need for the day is below.
          </p>
        </td></tr>

        <tr><td style="padding:24px 40px 0;">
          <p style="margin:0 0 12px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#9c836a;font-family:Georgia,serif;">Schedule</p>
          <table width="100%" cellpadding="0" cellspacing="0"
            style="background:#f9f5ef;border-left:3px solid #c9a97a;padding:16px 20px;border-radius:2px;">
            <tr><td style="padding:0 20px 0;">
              ${schedule}
            </td></tr>
          </table>
        </td></tr>

        <tr><td style="padding:24px 40px 0;">
          <p style="margin:0 0 8px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#9c836a;font-family:Georgia,serif;">Venue</p>
          <p style="margin:0;font-size:14px;line-height:1.75;color:#3d2e22;font-family:Georgia,serif;">
            <strong>${escapeHtml(wedding.venue_name)}</strong><br>
            ${escapeHtml(wedding.venue_address || "")}
          </p>
          ${mapsButton}
        </td></tr>

        ${wedding.dress_code ? `
        <tr><td style="padding:24px 40px 0;">
          <p style="margin:0 0 8px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#9c836a;font-family:Georgia,serif;">Dress Code</p>
          <p style="margin:0;font-size:14px;color:#3d2e22;font-family:Georgia,serif;">${escapeHtml(wedding.dress_code)}</p>
        </td></tr>` : ""}

        ${gettingThere}
        ${updateRsvp}

        <tr><td style="padding:32px 40px 20px;">
        </td></tr>
        <tr><td style="padding:16px 40px;background:#f2ede6;border-top:1px solid #e8e0d5;">
          <p style="margin:0;font-size:12px;color:#a89380;text-align:center;font-family:Georgia,serif;font-style:italic;">
            With love, ${escapeHtml(coupleNames)}
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

const ASSIGNEE_LABELS = { both: "Both", bride: "Bride", groom: "Groom" };

// Couple-facing daily digest: one row per checklist task with a reminder firing
// today. Sent to HOST_EMAIL, matching the guest templates' visual language.
function checklistDigestHtml({ entries, coupleNames, wedding, todayISO }) {
  const taskRows = entries
    .map(({ task, dueDate }) => {
      const overdue = dueDate < todayISO;
      const meta = [task.category, ASSIGNEE_LABELS[task.assignee] || ""].filter(Boolean).join(" · ");
      return `<tr>
        <td style="padding:12px 0;border-bottom:1px solid #efe8dd;">
          <p style="margin:0;font-size:15px;line-height:1.5;color:#3d2e22;font-family:Georgia,serif;">${escapeHtml(task.text)}</p>
          ${meta ? `<p style="margin:2px 0 0;font-size:12px;color:#9c836a;font-family:Georgia,serif;">${escapeHtml(meta)}</p>` : ""}
        </td>
        <td style="padding:12px 0 12px 16px;border-bottom:1px solid #efe8dd;text-align:right;white-space:nowrap;vertical-align:top;">
          <p style="margin:0;font-size:13px;color:${overdue ? "#b03a2e" : "#5c4a39"};font-family:Georgia,serif;">
            ${overdue ? "<strong>Overdue</strong> · " : ""}Due ${formatDate(dueDate)}
          </p>
        </td>
      </tr>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f9f6f1;font-family:Georgia,'Times New Roman',serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9f6f1;">
    <tr><td align="center" style="padding:32px 16px;">
      <table width="520" cellpadding="0" cellspacing="0"
        style="max-width:520px;width:100%;background:#fffdf9;border-radius:4px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.08);">
        <tr><td style="padding:40px 40px 32px;">
          <p style="margin:0 0 6px;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#9c836a;font-family:Georgia,serif;">
            ${escapeHtml(coupleNames)} — Planning Checklist
          </p>
          <h1 style="margin:0 0 20px;font-size:24px;font-weight:normal;line-height:1.4;color:#3d2e22;font-family:Georgia,serif;">
            ${entries.length === 1 ? "A task needs" : `${entries.length} tasks need`} your attention
          </h1>
          <p style="margin:0 0 20px;font-size:15px;line-height:1.8;color:#5c4a39;font-family:Georgia,serif;">
            Reminders you set for these checklist tasks came due today${wedding.wedding_date ? ` — the big day is ${formatDate(wedding.wedding_date)}` : ""}.
          </p>
          <table width="100%" cellpadding="0" cellspacing="0">
            ${taskRows}
          </table>
          <p style="margin:28px 0 0;font-size:13px;line-height:1.7;color:#9c836a;font-family:Georgia,serif;font-style:italic;">
            Tick a task off in the admin checklist and its remaining reminders stop automatically.
          </p>
        </td></tr>
        <tr><td style="padding:16px 40px;background:#f2ede6;border-top:1px solid #e8e0d5;">
          <p style="margin:0;font-size:12px;color:#a89380;text-align:center;font-family:Georgia,serif;font-style:italic;">
            Wedding Tracker — planning checklist reminders
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}
