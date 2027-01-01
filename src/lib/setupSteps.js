const GUIDE = "https://github.com/shangweisong/wedding-tracker/blob/main/docs/USER_GUIDE.md";

// PostgREST / Postgres codes for a function or table that isn't there.
const NOT_CREATED = ["PGRST202", "PGRST205", "42883", "42P01"];

// What still stands between a connected deployment and a working one, in the
// order to do it. Empty while loading, and when everything is in place.
//   wedding      undefined = not loaded, null = no row yet
//   loadError    why it didn't load, if it didn't
//   helperExists false only when the database says there is no such account;
//                null when unknown (e.g. the database predates auth_account_exists)
export function setupSteps({ wedding, loadError, helperExists, helperEmail }) {
  if (wedding === undefined && loadError) {
    return NOT_CREATED.includes(loadError.code)
      ? [{ id: "database", text: "The database tables haven't been created yet.", link: { label: "Run the database setup", href: `${GUIDE}#1a-database` } }]
      : [{ id: "connection", text: "The app can't reach your Supabase project. Check your connection, that the project isn't paused, and the URL and key you deployed with.", link: { label: "Check the settings", href: `${GUIDE}#2-configure-environment-variables` } }];
  }
  if (wedding === undefined) return [];
  return [
    helperExists === false && { id: "helper", text: `The bridal team can't sign in yet: there is no account for ${helperEmail}.`, link: { label: "Create the account", href: `${GUIDE}#1b-auth-accounts` } },
    !wedding?.wedding_date && { id: "details", text: "Your wedding date isn't set.", action: "Add wedding details", link: { label: "Guide", href: `${GUIDE}#5-finish-up` } },
  ].filter(Boolean);
}
