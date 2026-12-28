import { useState } from "react";
import VendorCard from "./VendorCard.jsx";
import { fmtMoney, computeCategoryStats } from "../lib/budgetUtils.js";
import "./CategorySection.css";

export default function CategorySection({
  category,
  vendors,
  onAddVendor,
  onEditVendor,
  onDeleteVendor,
}) {
  const [open, setOpen] = useState(true);

  const [{ isOverBudget, committed, paid }] = computeCategoryStats([category], vendors);

  return (
    <>
      <div className="cat-section">
        <div
          className={`cat-section-header ${isOverBudget ? "over-budget" : ""}`}
          onClick={() => setOpen((o) => !o)}
        >
          <div className="cat-section-title">
            {category.label}
            {isOverBudget && " ⚠"}
          </div>
          <div className={`cat-section-meta ${isOverBudget ? "over" : ""}`}>
            {fmtMoney(committed)} committed
            {category.cap > 0 && ` / ${fmtMoney(category.cap)} cap`}
            {paid > 0 && ` · ${fmtMoney(paid)} paid`}
            {vendors.length > 0 && ` · ${vendors.length} vendor${vendors.length !== 1 ? "s" : ""}`}
          </div>
          <span className={`cat-chevron ${open ? "open" : ""}`}>▶</span>
        </div>

        {open && (
          <div className="cat-vendor-list">
            {vendors.map((v) => (
              <VendorCard
                key={v.id}
                vendor={v}
                onEdit={() => onEditVendor(v)}
                onDelete={() => onDeleteVendor(v)}
              />
            ))}
            <button
              type="button"
              className="cat-add-btn"
              onClick={() => onAddVendor(category.key)}
            >
              + Add vendor to {category.label}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
