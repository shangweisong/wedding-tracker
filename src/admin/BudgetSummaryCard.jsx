import { useState } from "react";
import { computeCategoryStats, computeOverallStats, fmtMoney } from "../lib/budgetUtils.js";
import "./BudgetSummaryCard.css";

export default function BudgetSummaryCard({
  overallCap,
  categories,
  vendors,
  onEditCap,
  onManageCategories,
}) {
  const [editingCap, setEditingCap] = useState(false);
  const [capInput, setCapInput] = useState("");

  const { totalCommitted, totalPaid, isOverBudget } = computeOverallStats(overallCap, vendors);
  const catStats = computeCategoryStats(categories, vendors).filter((s) => s.category.cap > 0 || s.committed > 0);

  const totalToPayOut = Math.max(0, totalCommitted - totalPaid);
  const available = overallCap > 0 ? overallCap - totalCommitted : 0;

  // Three-segment bar — each as % of overallCap, capped so they don't overflow visually
  const paidPct      = overallCap > 0 ? Math.min(100, (totalPaid      / overallCap) * 100) : 0;
  const toPayPct     = overallCap > 0 ? Math.min(100 - paidPct, (totalToPayOut / overallCap) * 100) : 0;

  // Category planning — only categories with a cap set count
  const cappedCats       = categories.filter((c) => c.cap > 0);
  const categoryAllocated = cappedCats.reduce((s, c) => s + c.cap, 0);
  const isOverPlanned    = overallCap > 0 && categoryAllocated > overallCap;
  const unplanned        = overallCap > 0 ? overallCap - categoryAllocated : 0;
  const planPct          = overallCap > 0 ? Math.min(100, (categoryAllocated / overallCap) * 100) : 0;

  // No total yet: ask for it before anything else.
  const settingFirst = !(overallCap > 0) && !editingCap;

  const startEditCap = () => {
    setCapInput(overallCap > 0 ? String(overallCap) : "");
    setEditingCap(true);
  };
  const saveCap = () => {
    // Clamp to non-negative: min="0" is only a UI hint; a pasted/typed negative
    // would otherwise persist ("-500" is truthy, so `|| 0` doesn't catch it).
    onEditCap(Math.max(0, Number(capInput) || 0));
    setEditingCap(false);
  };

  return (
    <>
      <div className="budget-summary-card">

        {/* Header */}
        <div className="budget-summary-header">
          <div className="budget-summary-title">Budget Overview</div>
          <button className="cap-hint-btn" onClick={onManageCategories}>
            Manage categories →
          </button>
        </div>

        {/* Total budget */}
        <div className="budget-cap-row">
          {settingFirst && (
            <p className="cap-first">
              Start with your total budget. Then set a limit for each category and add vendors as you book them.
            </p>
          )}
          {editingCap || settingFirst ? (
            <div className="cap-edit-form">
              <label className="cap-edit-label" htmlFor="total-budget">Total budget $</label>
              <input
                className="cap-edit-input"
                id="total-budget"
                type="number"
                min="0"
                inputMode="decimal"
                autoFocus={editingCap}
                value={capInput}
                onChange={(e) => setCapInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !(settingFirst && !(Number(capInput) > 0))) saveCap();
                  if (e.key === "Escape") setEditingCap(false);
                }}
              />
              <button className="cap-save-btn" onClick={saveCap} disabled={settingFirst && !(Number(capInput) > 0)}>Save</button>
              {editingCap && <button className="cap-cancel-btn" aria-label="Cancel" onClick={() => setEditingCap(false)}>✕</button>}
            </div>
          ) : (
            <div className="budget-cap-display">
              <div className="budget-big-num">
                {fmtMoney(overallCap)}
              </div>
              <div className="budget-big-label">total budget</div>
              {/* Committed spend = sum of every category's contracted vendor totals (#123) */}
              {totalCommitted > 0 && (
                <div className="budget-spent-group">
                  <div className={`budget-big-num ${isOverBudget ? "spent-over" : ""}`}>
                    {fmtMoney(totalCommitted)}
                  </div>
                  <div className="budget-big-label">total spent{isOverBudget ? " ⚠" : ""}</div>
                </div>
              )}
              <button className="cap-hint-btn" onClick={startEditCap}>
                Edit
              </button>
            </div>
          )}
        </div>

        {/* Three-segment execution bar + stats */}
        {overallCap > 0 && (
          <>
            <div className="budget-exec-bar">
              <div
                className="budget-exec-bar-seg"
                style={{ width: `${paidPct}%`, background: "#82d9a0" }}
              />
              <div
                className="budget-exec-bar-seg"
                style={{
                  width: `${toPayPct}%`,
                  background: isOverBudget ? "#f1948a" : "var(--gold)",
                }}
              />
            </div>

            <div className="budget-exec-stats">
              <span className="exec-stat">
                <span className="exec-dot" style={{ background: "#82d9a0" }} />
                <strong>{fmtMoney(totalPaid)}</strong>&nbsp;paid
              </span>
              {totalToPayOut > 0 && (
                <span className="exec-stat">
                  <span className="exec-dot" style={{ background: isOverBudget ? "#f1948a" : "var(--gold)" }} />
                  <strong>{fmtMoney(totalToPayOut)}</strong>&nbsp;to pay
                </span>
              )}
              <span className={`exec-stat ${isOverBudget ? "over" : ""}`}>
                <span className="exec-dot" style={{ background: isOverBudget ? "#f1948a" : "rgba(255,255,255,0.2)" }} />
                {isOverBudget ? (
                  <><strong>{fmtMoney(Math.abs(available))}</strong>&nbsp;over budget ⚠</>
                ) : (
                  <><strong>{fmtMoney(available)}</strong>&nbsp;available</>
                )}
              </span>
            </div>

            {/* Category planning section */}
            {cappedCats.length > 0 && (
              <div className="budget-planning-section">
                <div className="budget-planning-header">
                  <span className="budget-planning-title">Category budgets</span>
                  <span className={`budget-planning-amount ${isOverPlanned ? "over" : ""}`}>
                    {fmtMoney(categoryAllocated)} planned of {fmtMoney(overallCap)}
                    {isOverPlanned && " ⚠"}
                  </span>
                </div>
                <div className="budget-plan-bar">
                  <div
                    className="budget-plan-bar-fill"
                    style={{
                      width: `${planPct}%`,
                      background: isOverPlanned ? "#f1948a" : "rgba(201,168,76,0.55)",
                    }}
                  />
                </div>
                <div className="budget-planning-sub">
                  {cappedCats.length} {cappedCats.length === 1 ? "category" : "categories"} with budgets set
                  {!isOverPlanned && unplanned > 0 && (
                    <> · <span style={{ color: "rgba(255,255,255,0.45)" }}>{fmtMoney(unplanned)} unplanned</span></>
                  )}
                  {isOverPlanned && (
                    <> · <span style={{ color: "#f1948a" }}>categories exceed total budget by {fmtMoney(categoryAllocated - overallCap)}</span></>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {/* Per-category breakdown */}
        {catStats.length > 0 && (
          <div className="budget-cat-list">
            {catStats.map(({ category, committed, isOverBudget: catOver }) => {
              const catPct = category.cap > 0
                ? Math.min(100, (committed / category.cap) * 100)
                : committed > 0 ? 100 : 0;
              const catColor = catOver ? "#f1948a" : catPct > 80 ? "#f0c060" : "var(--gold)";
              return (
                <div key={category.key} className="budget-cat-row">
                  <div className={`budget-cat-name ${catOver ? "over" : ""}`}>
                    {category.label}{catOver && " ⚠"}
                  </div>
                  <div className="budget-cat-amounts">
                    {fmtMoney(committed)}
                    {category.cap > 0 && (
                      <span style={{ opacity: 0.5 }}> / {fmtMoney(category.cap)}</span>
                    )}
                  </div>
                  <div className="budget-cat-bar-wrap">
                    <div
                      className="budget-cat-bar-fill"
                      style={{ width: `${catPct}%`, background: catColor }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

      </div>
    </>
  );
}
