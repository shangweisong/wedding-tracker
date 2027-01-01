import { useState } from "react";

const HIDDEN_KEY = "setupStepsHidden";

// What is left to set up, above the couple's dashboard until it is all done.
// Hiding it leaves a one-line reminder, and lasts until the steps change.
export default function SetupStepsPanel({ steps, onAddDetails, onRecheck }) {
  const key = steps.map((s) => s.id).join();
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDDEN_KEY));
  if (steps.length === 0) return null;
  const open = hidden !== key;
  const toggle = () => {
    const next = open ? key : "";
    localStorage.setItem(HIDDEN_KEY, next);
    setHidden(next);
  };
  return (
    <section className={`setup-panel${open ? "" : " is-collapsed"}`} aria-label="Setup steps">
      <div className="setup-panel-head">
        <div className="setup-title">🔧 Setup incomplete: {steps.length} {steps.length === 1 ? "step" : "steps"} remaining</div>
        <button type="button" className="setup-toggle-btn" aria-expanded={open} onClick={toggle}>
          {open ? "Hide setup steps" : "Show setup steps"}
        </button>
      </div>
      {open && (
        <>
          <div className="setup-steps">
            {steps.map((s, i) => (
              <div className="setup-step" key={s.id}>
                <div className="step-num">{i + 1}</div>
                <div className="step-text">
                  <div>{s.text}</div>
                  <div className="step-actions">
                    {s.action && <button type="button" className="setup-toggle-btn" onClick={onAddDetails}>{s.action}</button>}
                    <a className="setup-toggle-btn" href={s.link.href} target="_blank" rel="noreferrer">{s.link.label} ↗</a>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <button type="button" className="setup-toggle-btn setup-recheck" onClick={onRecheck}>Check again</button>
        </>
      )}
    </section>
  );
}
