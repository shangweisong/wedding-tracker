import { computeGanttLayout } from "../lib/runsheetGantt.js";
import { formatTimeLabel } from "../lib/runsheetTime.js";
import "./RunsheetGantt.css";

// Shared read-only Gantt/timeline view of runsheet items (#121). Used by the
// admin RunsheetTab (English-only) and the public RunsheetPage (localized):
// the component itself is i18n-free — the public page passes translated
// strings via the `labels`/`formatDuration` props, the admin passes nothing.

const AXIS_H = 26;   // hour-label row height
const ROW_H = 38;    // lane row height
const BAR_H = 30;
const HOUR_W = 64;   // min px per hour before horizontal scroll kicks in

const DEFAULT_LABELS = {
  empty: "Nothing scheduled yet — set start times in the list view.",
  unscheduled: "Unscheduled",
};

const defaultFormatDuration = (n) => `${n} min`;

export default function RunsheetGantt({ items, labels, formatDuration }) {
  const l = { ...DEFAULT_LABELS, ...labels };
  const fmtDur = formatDuration ?? defaultFormatDuration;
  const { scheduled, unscheduled, laneCount, windowStartMin, windowEndMin, hourTicks } =
    computeGanttLayout(items);
  const hours = (windowEndMin - windowStartMin) / 60;

  return (
    <div className="rsg-card">
      {scheduled.length === 0 ? (
        <div className="rsg-empty">{l.empty}</div>
      ) : (
        <div className="rsg-scroll">
          <div
            className="rsg-chart"
            style={{
              minWidth: hours * HOUR_W,
              height: AXIS_H + laneCount * ROW_H,
              "--rsg-axis-h": `${AXIS_H}px`,
              "--rsg-bar-h": `${BAR_H}px`,
            }}
          >
            {hourTicks.map((t) => (
              <div key={t.min}>
                <span className="rsg-tick-label" style={{ left: `${t.leftPct}%` }}>{t.label}</span>
                <div className="rsg-tick-line" style={{ left: `${t.leftPct}%` }} />
              </div>
            ))}
            {scheduled.map((s) => (
              <div
                key={s.item.id}
                className={`rsg-bar ${s.noDuration ? "rsg-bar-nodur" : ""}`}
                style={{
                  left: `${s.leftPct}%`,
                  width: `${s.widthPct}%`,
                  top: AXIS_H + s.lane * ROW_H + (ROW_H - BAR_H) / 2,
                }}
                title={[
                  s.item.event,
                  formatTimeLabel(s.item.startTime),
                  s.noDuration ? null : fmtDur(s.item.durationMin),
                  s.item.involved,
                ].filter(Boolean).join(" · ")}
              >
                <span className="rsg-bar-label">{s.item.event || "—"}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {unscheduled.length > 0 && (
        <div className="rsg-unscheduled">
          <span className="rsg-unscheduled-label">{l.unscheduled}</span>
          {unscheduled.map((item) => (
            <span key={item.id} className="rsg-chip">
              {item.event || "—"}
              {item.timeText?.trim() ? ` · ${item.timeText}` : ""}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
