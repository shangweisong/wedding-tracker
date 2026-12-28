import { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import { sb } from "../lib/supabase.js";
import { ClipboardText } from "@phosphor-icons/react";
import { useLocale } from "../i18n/index.jsx";
import LanguageSwitcher from "../i18n/LanguageSwitcher.jsx";
import { upgradeRunsheet, formatTimeLabel } from "../lib/runsheetTime.js";
import { coupleName } from "../lib/coupleName.js";
import RunsheetGantt from "../shared/RunsheetGantt.jsx";
import "./RunsheetPage.css";

function formatDate(dateStr) {
  if (!dateStr) return "";
  try {
    return new Date(dateStr + "T00:00:00").toLocaleDateString("en-SG", {
      weekday: "long", year: "numeric", month: "long", day: "numeric",
    });
  } catch {
    return dateStr;
  }
}

export default function RunsheetPage() {
  const { slug } = useParams();
  const { t } = useLocale();
  const [wedding, setWedding] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [view, setView] = useState("list"); // "list" | "gantt" (#121)

  useEffect(() => {
    async function load() {
      try {
        const rows = await sb.rpc("get_public_runsheet", { p_slug: slug });
        if (Array.isArray(rows) && rows.length > 0 && rows[0].is_runsheet_published) {
          setWedding(rows[0]);
        } else {
          setNotFound(true);
        }
      } catch {
        setNotFound(true);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [slug]);

  if (loading) {
    return (
      <div className="rs-loading">
        <div style={{ color: "var(--brown)", opacity: 0.4, fontSize: 14 }}>{t("runsheet.loading")}</div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="rs-not-found">
        <ClipboardText size={36} color="var(--brown)" style={{ opacity: 0.3 }} />
        <div className="rs-not-found-text">{t("runsheet.notAvailable")}</div>
      </div>
    );
  }

  // Published-but-never-re-edited runsheets may still carry legacy free-text
  // time/duration — upgrade in memory forever (idempotent, see runsheetTime.js).
  const items = upgradeRunsheet(wedding.runsheet);

  return (
    <div className="rs-page">

      <header className="rs-page-header">
        <LanguageSwitcher style={{ position: "absolute", top: 12, right: 12, color: "rgba(255,255,255,0.75)", background: "rgba(255,255,255,0.08)" }} />
        <div className="rs-page-subtitle">{t("runsheet.subtitle")}</div>
        <div className="rs-page-couple">{coupleName(wedding)}</div>
        <div className="rs-page-meta">
          {formatDate(wedding.wedding_date)}{wedding.venue_name ? ` · ${wedding.venue_name}` : ""}
        </div>
      </header>

      <div className="rs-page-content">
        {items.length === 0 ? (
          <div className="rs-page-empty">
            <ClipboardText size={36} color="var(--brown)" style={{ opacity: 0.3 }} />
            <div className="rs-page-empty-text">{t("runsheet.empty")}</div>
          </div>
        ) : (
          <>
            <div className="rs-view-row">
              <div className="rs-view-toggle">
                <button
                  className={`rs-view-btn ${view === "list" ? "active" : ""}`}
                  onClick={() => setView("list")}
                >
                  {t("runsheet.view.list")}
                </button>
                <button
                  className={`rs-view-btn ${view === "gantt" ? "active" : ""}`}
                  onClick={() => setView("gantt")}
                >
                  {t("runsheet.view.gantt")}
                </button>
              </div>
            </div>
            {view === "gantt" ? (
              <RunsheetGantt
                items={items}
                labels={{
                  empty: t("runsheet.ganttEmpty"),
                  unscheduled: t("runsheet.unscheduled"),
                }}
                formatDuration={(n) => t("runsheet.durationMins", { n })}
              />
            ) : (
              <div className="rs-timeline">
                {items.map((item) => (
                  <div key={item.id} className="rs-tl-item">
                    <div className="rs-tl-time">{formatTimeLabel(item.startTime) || item.timeText}</div>
                    <div className="rs-tl-gutter">
                      <div className="rs-tl-dot" />
                      <div className="rs-tl-vline" />
                    </div>
                    <div className="rs-tl-body">
                      <div className="rs-tl-event">{item.event}</div>
                      {(item.durationMin != null || item.durationText || item.involved) && (
                        <div className="rs-tl-meta">
                          {[
                            item.durationMin != null
                              ? t("runsheet.durationMins", { n: item.durationMin })
                              : item.durationText,
                            item.involved,
                          ].filter(Boolean).join(" · ")}
                        </div>
                      )}
                      {item.comments?.trim() && (
                        <div className="rs-tl-comments">{item.comments}</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <footer className="rs-page-footer">♡</footer>
    </div>
  );
}
