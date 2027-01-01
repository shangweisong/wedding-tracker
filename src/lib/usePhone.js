import { useSyncExternalStore } from "react";

// Same width as the 640px blocks in the CSS files.
const QUERY = "(max-width: 640px)";
const list = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(QUERY) : null);

const subscribe = (onChange) => {
  const mql = list();
  mql?.addEventListener("change", onChange);
  return () => mql?.removeEventListener("change", onChange);
};

/** True on phone-sized screens, and follows the screen when it turns. */
export const usePhone = () => useSyncExternalStore(subscribe, () => !!list()?.matches, () => false);
