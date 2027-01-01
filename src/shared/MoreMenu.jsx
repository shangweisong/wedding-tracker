import { useEffect, useRef, useState } from "react";
import "./MoreMenu.css";

/** A button that opens a short list of actions. Empty items are skipped. */
export default function MoreMenu({ label, children, className = "", items, align = "right" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const escape = (e) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      ref.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div className="more-menu" ref={ref}>
      <button type="button" className={className} aria-label={label} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {children ?? <span className="more-menu-dots" aria-hidden="true">⋯</span>}
      </button>
      {open && (
        <div className={`more-menu-list ${align}`}>
          {items.filter(Boolean).map(({ key, label: text, icon, active, onSelect }) => (
            <button
              key={key}
              type="button"
              className={`more-menu-item${active ? " active" : ""}`}
              onClick={() => { setOpen(false); onSelect(); }}
            >
              {icon}{text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
