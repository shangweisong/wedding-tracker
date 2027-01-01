const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Keeps Tab inside the topmost open dialog, so it can't reach the page behind it.
export function trapTab(e, root = document) {
  if (e.key !== "Tab") return;
  const dialogs = root.querySelectorAll(".modal-overlay, .setup-modal-overlay");
  const dialog = dialogs[dialogs.length - 1];
  if (!dialog) return;
  const stops = [...dialog.querySelectorAll(FOCUSABLE)].filter((el) => el.checkVisibility?.() ?? true);
  if (stops.length === 0) return;
  const first = stops[0];
  const last = stops[stops.length - 1];
  const active = root.activeElement;
  const leaving = !dialog.contains(active) || active === (e.shiftKey ? first : last);
  if (!leaving) return;
  e.preventDefault();
  (e.shiftKey ? last : first).focus();
}
