// Pure helpers for the "Invitations sent" log. It is only a record for the
// couple: it has no effect on RSVP forms, event answers or any count.
const SIDES = new Set(["bride", "groom"]);

/** Guests who registered themselves already had the details, so they count as sent. */
export const isSent = (g) => !!(g.invitation_sent_at || g.self_registered);

export function filterInvitations(guests, filter) {
  if (filter === "all") return guests;
  if (filter === "sent") return guests.filter(isSent);
  if (filter === "unsent") return guests.filter((g) => !isSent(g));
  if (SIDES.has(filter)) return guests.filter((g) => g.party === filter);
  return guests.filter((g) => g.relationship_group === filter);
}

/** Guests a mark/unmark would change; the rest keep the date they already have. */
export const needsSentUpdate = (guests, sent) => guests.filter((g) => !g.self_registered && isSent(g) !== sent);

export function formatSentDate(value) {
  const d = value ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
