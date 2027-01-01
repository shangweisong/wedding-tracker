import { lazy } from "react";
import { formatTime } from "../lib/format.js";
import { usePhone } from "../lib/usePhone.js";
import { Icon } from "../shared/icons.jsx";

const FloorplanPanel = lazy(() => import("./FloorplanPanel.jsx"));

export function DdayGuestsView({
  filtered,
  role,
  angbaoEnabled,
  onToggleCheckIn,
  onSetAngbao,
  onUpdateAmount,
  onStartEditAmount,
  onEndEditAmount,
  onEditGuest,
  onDeleteGuest,
  managing = false,
}) {
  const isPhone = usePhone();
  return (
    <div className="guest-grid">
      {filtered.length === 0 ? (
        <div className="empty">
          <div className="empty-icon">🌸</div>
          <div className="empty-text">No guests found</div>
          <div className="empty-sub">Try a different search or filter</div>
        </div>
      ) : filtered.map((g) => (
        <div key={g.id} className={`guest-card ${g.checked_in ? "checked-in" : "not-arrived"}`}>
          <button className={`checkin-btn ${g.checked_in ? "in" : "out"}`} aria-label={`${g.checked_in ? "Undo check-in for" : "Check in"} ${g.name}`} onClick={() => onToggleCheckIn(g)}>
            {g.checked_in ? <Icon.Check /> : <Icon.Plus />}
          </button>
          <div className="guest-info">
            <div className="guest-name">
              {g.name}
              {g.is_vip && <svg className="vip-star" viewBox="0 0 24 24" fill="currentColor"><polygon points="12,2 15.09,8.26 22,9.27 17,14.14 18.18,21.02 12,17.77 5.82,21.02 7,14.14 2,9.27 8.91,8.26"/></svg>}
            </div>
            <div className="guest-meta">
              <span className="table-badge">Table {g.table_number}</span>
              {g.checked_in && g.checked_in_at && <span className="time-badge">✓ {formatTime(g.checked_in_at)}</span>}
              {g.notes && role !== "helper" && <span>{g.notes}</span>}
            </div>
          </div>
          {angbaoEnabled && (
            <div className="angbao-area">
              {/* Since #151 the received toggle is shown to BOTH roles —
                  it routes through the helper-callable
                  set_guest_angbao_received RPC. Amounts stay couple-only
                  (#92/#99): the helper's projection carries no
                  angbao_amount and the input never renders for them. */}
              <button className={`angbao-toggle ${g.angbao_given ? "given" : "not-given"}`} onClick={() => onSetAngbao(g, !g.angbao_given)}>
                🧧 {g.angbao_given ? "Gave" : isPhone ? "Not yet" : "No angbao yet"}
              </button>
              {role !== "helper" && g.angbao_given && (
                <input
                  className="amount-input"
                  aria-label={`Ang-bao amount from ${g.name}`}
                  type="number"
                  placeholder="$0"
                  value={g.angbao_amount || ""}
                  onChange={(e) => onUpdateAmount(g, e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={() => onStartEditAmount(g.id)}
                  onBlur={() => onEndEditAmount(g.id)}
                />
              )}
              {g.draw_number ? <span className="draw-badge" title="Lucky-draw number">🎟 #{g.draw_number}</span> : null}
            </div>
          )}
          {role !== "helper" && managing && (
            <div className="guest-actions">
              <button className="icon-btn" aria-label={`Edit ${g.name}`} onClick={() => onEditGuest(g)}>
                <Icon.Edit />
              </button>
              <button className="icon-btn danger" aria-label={`Delete ${g.name}`} onClick={() => onDeleteGuest(g)}><Icon.Trash /></button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function DdayTablesView({
  tables,
  tableSide,
  floorplans,
  onSaveFloorplans,
  showToast,
  activePopup,
  onTogglePopup,
  role,
  angbaoEnabled,
  onToggleCheckIn,
  onSetAngbao,
  onUpdateAmount,
  onStartEditAmount,
  onEndEditAmount,
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      {/* Floorplan snapshots (#162): read-only for BOTH roles on D-Day —
          the couple manages them in Planning → Seating. */}
      <FloorplanPanel
        floorplans={floorplans}
        isReadOnly
        onSave={onSaveFloorplans}
        showToast={showToast}
      />
      <div className="tables-grid">
        {Object.keys(tables).sort((a, b) => Number(a) - Number(b)).map((tNum) => {
          const tGuests = tables[tNum];
          const tArrived = tGuests.filter((g) => g.checked_in).length;
          return (
            <div key={tNum} className="table-card" style={{
              background: tableSide[tNum] === "bride" ? "#fff0f5" : tableSide[tNum] === "groom" ? "#f0f5ff" : "white",
              borderColor: tableSide[tNum] === "bride" ? "rgba(255,182,193,0.6)" : tableSide[tNum] === "groom" ? "rgba(173,198,255,0.6)" : "rgba(201,168,76,0.15)",
            }}>
              <div className="table-header">
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <div className="table-title">Table {tNum}</div>
                  {tableSide[tNum] === "bride" && <span style={{ fontSize: 12, background: "rgba(255,182,193,0.4)", color: "#c2185b", padding: "2px 8px", borderRadius: "20px", fontWeight: 500, letterSpacing: "0.05em" }}>💐 Bride</span>}
                  {tableSide[tNum] === "groom" && <span style={{ fontSize: 12, background: "rgba(173,198,255,0.4)", color: "#1565c0", padding: "2px 8px", borderRadius: "20px", fontWeight: 500, letterSpacing: "0.05em" }}>🤵 Groom</span>}
                </div>
                <div className="table-count">{tArrived}/{tGuests.length} arrived</div>
              </div>
              <div className="table-progress">
                <div className="table-progress-bar" style={{ width: `${tGuests.length ? (tArrived / tGuests.length) * 100 : 0}%` }} />
              </div>
              <div className="table-guests">
                {tGuests.map((g) => (
                  <div key={g.id} className="table-guest-row" style={{ position: "relative" }}>
                    <div className="status-dot" style={{ background: g.checked_in ? "var(--green)" : "rgba(201,168,76,0.3)" }} />
                    <button
                      className="table-guest-name-btn"
                      onClick={() => onTogglePopup(g.id)}
                    >
                      {g.name}
                    </button>
                    {angbaoEnabled && g.angbao_given && <span style={{ fontSize: "14px" }}>🧧</span>}
                    {g.is_vip && <span style={{ fontSize: "12px", color: "var(--gold-dark)" }} role="img" aria-label="VIP">★</span>}
                    {activePopup === g.id && (
                      <div className="guest-quick-popup">
                        <div className="popup-name">{g.name}</div>
                        <div className="popup-row">
                          <span className="popup-label">Checked in</span>
                          <button
                            className={`checkin-btn ${g.checked_in ? "in" : "out"}`}
                            style={{ width: "32px", height: "32px" }}
                            aria-label={g.checked_in ? "Undo check-in" : "Check in"}
                            onClick={(e) => { e.stopPropagation(); onToggleCheckIn(g); }}
                          >
                            {g.checked_in ? <Icon.Check /> : <Icon.Plus />}
                          </button>
                        </div>
                        {angbaoEnabled && (
                          <div className="popup-row">
                            <span className="popup-label">Angbao</span>
                            <button
                              className={`angbao-toggle ${g.angbao_given ? "given" : "not-given"}`}
                              onClick={(e) => { e.stopPropagation(); onSetAngbao(g, !g.angbao_given); }}
                            >
                              🧧 {g.angbao_given ? "Received" : "Not yet"}
                            </button>
                          </div>
                        )}
                        {angbaoEnabled && role !== "helper" && g.angbao_given && (
                          <div className="popup-row">
                            <span className="popup-label">Amount ($)</span>
                            <input
                              className="popup-amount"
                              aria-label="Ang-bao amount"
                              type="number"
                              placeholder="0"
                              value={g.angbao_amount || ""}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => onUpdateAmount(g, e.target.value)}
                              onFocus={() => onStartEditAmount(g.id)}
                              onBlur={() => onEndEditAmount(g.id)}
                            />
                          </div>
                        )}
                        {angbaoEnabled && g.draw_number ? (
                          <div className="popup-row">
                            <span className="popup-label">Lucky draw</span>
                            <span className="draw-badge">🎟 #{g.draw_number}</span>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
        {Object.keys(tables).length === 0 && (
          <div className="empty"><div className="empty-icon">🪑</div><div className="empty-text">No tables yet</div><div className="empty-sub">Add guests with table numbers</div></div>
        )}
      </div>
    </div>
  );
}

export function SubmissionsView({ submissions, onViewReceipt, onOpenApprove, onReject }) {
  return (
    <div className="subs-list">
      {submissions.length === 0 ? (
        <div className="empty">
          <div className="empty-icon">📨</div>
          <div className="empty-text">No guest uploads yet</div>
          <div className="empty-sub">Guests can optionally upload a receipt from the gift page. You can always confirm in person instead.</div>
        </div>
      ) : submissions.map((s) => (
        <div key={s.id} className={`sub-row is-${s.status}`}>
          <div style={{ flex: 1 }}>
            <div className="sub-name">{s.guest_name}</div>
            <div className="sub-meta">{formatTime(s.created_at)}{s.status !== "pending" ? ` · ${s.status}` : ""}</div>
          </div>
          <div className="sub-claim">{s.claimed_amount ? `$${s.claimed_amount}` : "—"}</div>
          <div className="sub-actions">
            <button className="btn btn-outline btn-sm" onClick={() => onViewReceipt(s)}>View receipt</button>
            {s.status === "pending" ? (
              <>
                <button className="btn btn-gold btn-sm" onClick={() => onOpenApprove(s)}>Approve</button>
                <button className="btn btn-outline btn-sm" onClick={() => onReject(s)}>Reject</button>
              </>
            ) : (
              <span className={`sub-status ${s.status}`}>{s.status}</span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
