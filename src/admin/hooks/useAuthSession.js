import { useState, useEffect, useRef } from "react";
import { isDemoMode, supabase, COUPLE_EMAIL, HELPER_EMAIL, getRole } from "../../lib/supabase.js";

// Manages admin authentication state, role selection, lockout handling, and sign-out.
export function useAuthSession({ onHelperLanding } = {}) {
  const [unlocked, setUnlocked] = useState(isDemoMode);
  const [role, setRole] = useState(isDemoMode ? "couple" : null); // 'couple' | 'helper'
  const [selectedRole, setSelectedRole] = useState(null); // chosen on login screen before auth
  const [accessCode, setAccessCode] = useState("");
  const [pinError, setPinError] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [pinFailCount, setPinFailCount] = useState(0);
  const [pinLocked, setPinLocked] = useState(false);

  const lockTimerRef = useRef(null);
  const onHelperLandingRef = useRef(onHelperLanding);
  useEffect(() => {
    onHelperLandingRef.current = onHelperLanding;
  }, [onHelperLanding]);

  useEffect(() => () => clearTimeout(lockTimerRef.current), []);

  // Restore an existing session on load (Supabase persists it in localStorage).
  useEffect(() => {
    if (isDemoMode) return;
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) return;
      const r = getRole(data.session.user.email);
      if (!r) { supabase.auth.signOut(); return; } // unrecognised account — fail closed
      // No JWT app_role claim to sync: public.is_helper() enforces the split at the
      // DB layer from the signed-in email (auth.email()) directly.
      setRole(r);
      if (r === "helper") onHelperLandingRef.current?.();
      setUnlocked(true);
    });
  }, []);

  const startLockout = () => {
    setPinError("Too many attempts — wait 60 seconds before trying again");
    setPinLocked(true);
    clearTimeout(lockTimerRef.current);
    lockTimerRef.current = setTimeout(() => {
      setPinLocked(false);
      setPinFailCount(0);
      setPinError("");
    }, 60_000);
  };

  const unlock = async (e) => {
    e?.preventDefault?.();
    if (isDemoMode) { setUnlocked(true); return; }
    if (!accessCode || unlocking || !selectedRole || pinLocked) return;
    setUnlocking(true);
    setPinError("");
    // The access code is verified server-side by Supabase Auth — it is never
    // compared in the browser and never shipped in the bundle.
    const email = selectedRole === "couple" ? COUPLE_EMAIL : HELPER_EMAIL;
    const { error } = await supabase.auth.signInWithPassword({ email, password: accessCode });
    setUnlocking(false);
    if (error) {
      // Only genuine wrong-code rejections should burn toward the lockout.
      // Transient failures (network blips, outages) must not lock out a helper
      // who typed the correct code; server rate-limits pause without counting.
      const msg = error.message?.toLowerCase() || "";
      const isRateLimited =
        error.status === 429 || msg.includes("too many") || msg.includes("rate");
      const isInvalidCredential =
        error.code === "invalid_credentials" ||
        msg.includes("invalid login credentials") ||
        msg.includes("invalid credentials");
      if (isRateLimited) {
        // Throttled by the server — cool down but don't count it as a bad code.
        startLockout();
        setAccessCode("");
      } else if (isInvalidCredential) {
        const newCount = pinFailCount + 1;
        setPinFailCount(newCount);
        if (newCount >= 3) {
          startLockout();
        } else {
          setPinError("Incorrect access code, try again");
        }
        setAccessCode("");
      } else {
        // Transient/network error — let them retry without penalty or retyping.
        setPinError("Something went wrong — please try again");
      }
    } else {
      // Role is enforced at the DB layer by public.is_helper(), which reads the
      // signed-in email (auth.email()) directly — no JWT app_role claim to sync.
      setRole(selectedRole);
      if (selectedRole === "helper") onHelperLandingRef.current?.();
      setUnlocked(true);
    }
  };

  const resetRoleSelection = () => {
    clearTimeout(lockTimerRef.current);
    setSelectedRole(null);
    setAccessCode("");
    setPinError("");
    setPinFailCount(0);
    setPinLocked(false);
  };

  const signOut = async (onSignedOut) => {
    clearTimeout(lockTimerRef.current);
    await supabase.auth.signOut();
    try { localStorage.removeItem("wishesWrappedSession"); } catch { /* ignore */ }
    setUnlocked(false);
    setRole(null);
    setSelectedRole(null);
    setAccessCode("");
    setPinError("");
    setPinFailCount(0);
    setPinLocked(false);
    onSignedOut?.();
  };

  return {
    unlocked,
    role,
    selectedRole,
    setSelectedRole,
    accessCode,
    setAccessCode,
    pinError,
    setPinError,
    unlocking,
    pinLocked,
    unlock,
    resetRoleSelection,
    signOut,
  };
}
