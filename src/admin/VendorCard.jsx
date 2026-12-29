import { computeVendorMilestones, vendorCommitted, vendorPaid, fmtMoney } from "../lib/budgetUtils.js";
import "./VendorCard.css";

const STATUS_COLORS = {
  enquiring: { bg: "rgba(201,168,76,0.1)",  color: "var(--gold-dark)", label: "Enquiring" },
  booked:    { bg: "rgba(100,149,237,0.12)", color: "#3a6bb5",          label: "Booked"    },
};

export default function VendorCard({ vendor, onEdit, onDelete }) {
  const ms  = computeVendorMilestones(vendor.milestones ?? []);
  const committed = vendorCommitted(vendor);
  const paid = vendorPaid(vendor);
  const st  = STATUS_COLORS[vendor.status] ?? STATUS_COLORS.enquiring;

  return (
    <>
      <div className="vendor-card">
        <div className="vendor-card-header">
          <div className="vendor-card-header-left">
            <div className="vendor-company">{vendor.company_name}</div>
            {committed > 0 && (
              <div className="vendor-contract">{fmtMoney(committed)}</div>
            )}
          </div>
          <span className="vendor-status-badge" style={{ background: st.bg, color: st.color }}>
            {st.label}
          </span>
          {vendor.is_fully_paid && (
            <span className="vendor-status-badge" style={{ background: "rgba(46,125,79,0.15)", color: "#2e7d4f" }}>
              Fully paid
            </span>
          )}
          <div className="vendor-card-actions">
            <button className="vendor-action-btn edit" onClick={onEdit}>
              Edit
            </button>
            <button className="vendor-action-btn remove" onClick={onDelete}>
              Delete
            </button>
          </div>
        </div>

        {(vendor.contact_name || vendor.phone || vendor.email) && (
          <div className="vendor-meta">
            {vendor.contact_name && <span>{vendor.contact_name}</span>}
            {vendor.phone && <span>📞 {vendor.phone}</span>}
            {vendor.email && <span>✉ {vendor.email}</span>}
          </div>
        )}

        {committed > 0 && (
          <div className="vendor-milestone-line">
            {(vendor.milestones ?? []).length > 0
              ? `${fmtMoney(paid)} paid · ${fmtMoney(Math.max(0, committed - paid))} remaining`
              : paid > 0
                ? `${fmtMoney(paid)} paid`
                : "No payments recorded yet"}
            {ms.overdueCount > 0 && !vendor.is_fully_paid && (
              <span className="vendor-overdue">
                {" "}· {ms.overdueCount} overdue
              </span>
            )}
          </div>
        )}

        {vendor.notes && (
          <div style={{ fontSize: 12, color: "var(--brown)", opacity: 0.8, fontStyle: "italic" }}>
            {vendor.notes}
          </div>
        )}
      </div>
    </>
  );
}
