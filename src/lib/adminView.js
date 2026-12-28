// The admin's open tab, kept in the address (#dday/tables) so a refresh returns to it.
export const HOME = { mode: "planning", view: "rsvp" };
export const HELPER_HOME = { mode: "dday", view: "guests" };

const VIEWS = {
  planning: ["rsvp", "seating", "wedding-page", "wishes-wrapped", "budget", "checklist", "photowall", "runsheet"],
  dday: ["guests", "tables", "submissions", "runsheet", "photowall-live", "wishes-wrapped"],
};

export const viewHash = ({ mode, view }) => (mode === HOME.mode && view === HOME.view ? "" : `#${mode}/${view}`);

// `unavailable` lists the tabs this site has turned off.
export function parseViewHash(hash, unavailable = []) {
  const [mode, view] = String(hash || "").replace(/^#/, "").split("/");
  return Object.hasOwn(VIEWS, mode) && VIEWS[mode].includes(view) && !unavailable.includes(view) ? { mode, view } : HOME;
}

// Helpers only have the D-Day tabs, without gift submissions.
export const helperView = (at) => (at.mode === "dday" && at.view !== "submissions" ? at : HELPER_HOME);
