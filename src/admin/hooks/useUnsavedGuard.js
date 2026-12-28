import { useCallback, useEffect, useRef } from "react";

// Tracks which couple forms hold unsaved edits, so leaving one asks first.
export function useUnsavedGuard() {
  const unsaved = useRef({});

  const reportUnsaved = useCallback((form, isUnsaved) => { unsaved.current[form] = isUnsaved; }, []);

  const canLeave = useCallback((form) => {
    if (unsaved.current[form] && !window.confirm("You have unsaved changes. Leave without saving them?")) return false;
    unsaved.current[form] = false;
    return true;
  }, []);

  // Closing or refreshing the browser tab: the browser shows its own warning.
  useEffect(() => {
    const warn = (e) => { if (Object.values(unsaved.current).some(Boolean)) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  return { reportUnsaved, canLeave };
}
