import { Link } from "react-router-dom";
import { Heart, UsersThree } from "@phosphor-icons/react";

export default function AdminLockScreen({
  selectedRole,
  onSelectRole,
  onResetRole,
  accessCode,
  onAccessCodeChange,
  pinError,
  unlocking,
  pinLocked,
  onUnlock,
  angbaoEnabled,
}) {
  return (
    <div className="pin-screen">
      <h1 className="pin-logo">♡ Wedding Day</h1>
      <div className="pin-sub">Guest Attendance Tracker</div>
      {!selectedRole ? (
        <div className="pin-box">
          <div className="pin-label">Who are you signing in as?</div>
          <div className="pin-role-btns">
            <button className="pin-role-btn" onClick={() => onSelectRole("couple")}>
              <span className="pin-role-icon"><Heart aria-hidden="true" /></span>
              <span className="pin-role-name">Couple</span>
              <span className="pin-role-desc">Full access</span>
            </button>
            <button className="pin-role-btn" onClick={() => onSelectRole("helper")}>
              <span className="pin-role-icon"><UsersThree aria-hidden="true" /></span>
              <span className="pin-role-name">Bridal Team</span>
              <span className="pin-role-desc">D-Day controls</span>
            </button>
          </div>
        </div>
      ) : (
        <form className="pin-box" onSubmit={onUnlock}>
          <button type="button" className="pin-back" onClick={onResetRole}>
            ← Back
          </button>
          <div className="pin-label">
            {selectedRole === "couple" ? "Enter couple access code" : "Enter bridal team access code"}
          </div>
          <input
            className="pin-input"
            type="password"
            autoFocus
            value={accessCode}
            onChange={(e) => onAccessCodeChange(e.target.value)}
            placeholder="Access code"
            autoComplete="current-password"
          />
          <button type="submit" className="pin-unlock" disabled={unlocking || !accessCode || pinLocked}>
            {unlocking ? "Checking…" : "Unlock"}
          </button>
          <div className="pin-error">{pinError}</div>
        </form>
      )}
      {angbaoEnabled && (
        <Link to="/pay" className="pin-paylink">
          Send a gift · Ang-Bao →
        </Link>
      )}
    </div>
  );
}
