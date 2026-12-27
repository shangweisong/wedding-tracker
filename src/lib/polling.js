// Visibility-aware polling & referentially-stable guest merging (#113).

// Runs `callback` every `intervalMs` only while the tab is visible, and triggers
// an immediate refresh when the user switches back to the tab.
export function createVisibilityPoller(
  callback,
  intervalMs = 5000,
  doc = typeof document !== "undefined" ? document : null
) {
  const interval = setInterval(() => {
    if (doc?.hidden) return;
    callback();
  }, intervalMs);

  const onVisibilityChange = () => {
    if (!doc?.hidden) callback();
  };

  doc?.addEventListener?.("visibilitychange", onVisibilityChange);

  return () => {
    clearInterval(interval);
    doc?.removeEventListener?.("visibilitychange", onVisibilityChange);
  };
}

function shallowRowEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const k of aKeys) {
    if (!Object.is(a[k], b[k])) return false;
  }
  return true;
}

// Merge a polled guest list against local state: keep local copies for rows
// with in-flight writes or a focused amount input, and return `prev` unchanged
// when every resulting row is shallow-equal so React skips re-rendering.
export function mergePolledGuests(prev, incoming, pendingIds, editingId) {
  const prevById = new Map(prev.map((p) => [p.id, p]));
  const next = incoming.map((row) =>
    pendingIds.has(row.id) || editingId === row.id
      ? prevById.get(row.id) ?? row
      : row
  );
  if (
    prev.length === next.length &&
    next.every((row, i) => shallowRowEqual(prev[i], row))
  ) {
    return prev;
  }
  return next;
}
