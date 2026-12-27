import { guestImportTemplateCSV } from "../lib/csv.js";
import { Icon } from "../shared/icons.jsx";

export function AngbaoPromptModal({ guest, onDismiss, onConfirm }) {
  if (!guest) return null;
  return (
    <div className="modal-overlay" onClick={onDismiss}>
      <div className="modal" style={{ maxWidth: "360px" }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">🧧 Angbao received?</div>
        <p style={{ margin: "4px 0 12px", color: "var(--brown)" }}>
          Did <strong>{guest.name}</strong> hand over an angbao?
        </p>
        <div className="modal-actions">
          <button className="btn btn-outline" onClick={onDismiss}>Not yet</button>
          <button className="btn btn-gold" autoFocus onClick={onConfirm}>
            Yes, received
          </button>
        </div>
      </div>
    </div>
  );
}

export function GuestFormModal({ mode, form, onFormChange, formNameError, onClearError, onClose, onSave }) {
  if (mode !== "add" && mode !== "edit") return null;
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{mode === "edit" ? "Edit Guest" : "Add Guest"}</div>
        <div className="form-grid">
          <div className="form-row">
            <div className="form-group" style={{ flex: 2 }}>
              <label className="form-label">Guest Name *</label>
              <input
                className="form-input"
                placeholder="Full name"
                value={form.name}
                onChange={(e) => { onFormChange({ ...form, name: e.target.value }); onClearError(); }}
                autoFocus
              />
              {formNameError && <div style={{ color: "#c0392b", fontSize: 12, marginTop: 4 }}>{formNameError}</div>}
            </div>
            <div className="form-group">
              <label className="form-label">Table No.</label>
              <input
                className="form-input"
                type="text"
                placeholder="e.g. 1 or VIP 1"
                value={form.table_number}
                onChange={(e) => onFormChange({ ...form, table_number: e.target.value })}
              />
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Notes (dietary, relationship…)</label>
            <input
              className="form-input"
              placeholder="e.g. Vegetarian, Uncle of bride"
              value={form.notes}
              onChange={(e) => onFormChange({ ...form, notes: e.target.value })}
            />
          </div>
          <div className="form-group">
            <label className="form-label">Side</label>
            <select className="form-input" value={form.party} onChange={(e) => onFormChange({ ...form, party: e.target.value })}>
              <option value="">— None —</option>
              <option value="bride">💐 Bride</option>
              <option value="groom">🤵 Groom</option>
            </select>
          </div>
          <label className="checkbox-label">
            <input type="checkbox" checked={form.is_vip} onChange={(e) => onFormChange({ ...form, is_vip: e.target.checked })} />
            Mark as VIP guest ★
          </label>
        </div>
        <div className="modal-actions">
          <button className="btn btn-outline" onClick={onClose}>Cancel</button>
          <button className="btn btn-gold" onClick={onSave}>
            {mode === "edit" ? "Save Changes" : "Add Guest"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function CsvUploadModal({ open, csvText, onCsvTextChange, syncing, onDownloadTemplate, onClose, onImport }) {
  if (!open) return null;
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">Import Guest List</div>
        <div className="form-grid">
          <div className="form-group">
            <label className="form-label">Upload CSV File</label>
            <input
              type="file"
              accept=".csv"
              className="form-input"
              onChange={(e) => {
                const file = e.target.files[0];
                if (file) { const r = new FileReader(); r.onload = (ev) => onCsvTextChange(ev.target.result); r.readAsText(file); }
              }}
            />
          </div>
          <div className="form-group">
            <label className="form-label">Or Paste CSV Text</label>
            <textarea
              className="form-input"
              rows={6}
              placeholder={"name,table,notes,vip\nTan Wei Ming,1,Best man,true\nLim Siew Yong,1,,false"}
              value={csvText}
              onChange={(e) => onCsvTextChange(e.target.value)}
              style={{ resize: "vertical" }}
            />
          </div>
          <div style={{ fontSize: "12px", color: "var(--brown)", opacity: 0.6, lineHeight: 1.5 }}>
            Required column: <strong>name</strong>. Optional: <strong>table</strong> (or table_number), <strong>notes</strong>, <strong>vip</strong> (true/false), <strong>party</strong> (bride/groom).
            {" "}Not sure of the format?{" "}
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{ marginTop: "6px" }}
              onClick={() => onDownloadTemplate(guestImportTemplateCSV())}
            >
              <Icon.Download /> Download template
            </button>
          </div>
        </div>
        <div className="modal-actions">
          <button className="btn btn-outline" onClick={onClose}>Cancel</button>
          <button className="btn btn-gold" onClick={onImport} disabled={!csvText.trim() || syncing}>
            {syncing ? "Importing…" : "Import Guests"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ApproveSubmissionModal({
  sub,
  guests,
  approveAmount,
  onApproveAmountChange,
  approveSearch,
  onApproveSearchChange,
  onViewReceipt,
  onFinalize,
  onApproveAsNew,
  onClose,
}) {
  if (!sub) return null;
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">Confirm Ang-Bao</div>
        <div className="approve-claim">
          <div><strong>{sub.guest_name}</strong> uploaded a receipt</div>
          <div style={{ fontSize: "13px", color: "var(--brown)", opacity: 0.7, marginTop: "4px" }}>
            Claimed amount: {sub.claimed_amount ? `$${sub.claimed_amount}` : "not stated"}
          </div>
          <button className="btn btn-outline btn-sm" style={{ marginTop: "8px" }} onClick={() => onViewReceipt(sub)}>View receipt</button>
        </div>
        <div className="form-grid">
          <div className="form-group">
            <label className="form-label">Confirmed amount ($)</label>
            <input className="form-input" type="number" placeholder="0" value={approveAmount} onChange={(e) => onApproveAmountChange(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label">Match to a guest on the list</label>
            <input className="form-input" placeholder="Search guests…" value={approveSearch} onChange={(e) => onApproveSearchChange(e.target.value)} />
            <div className="guest-pick-list" style={{ marginTop: "8px" }}>
              {guests
                .filter((g) => g.name.toLowerCase().includes(approveSearch.toLowerCase()))
                .slice(0, 30)
                .map((g) => (
                  <button key={g.id} className="guest-pick" onClick={() => onFinalize(sub, g, approveAmount)}>
                    {g.name} <span style={{ opacity: 0.55, fontSize: "12px" }}>· Table {g.table_number}{g.angbao_given ? " · already gave" : ""}</span>
                  </button>
                ))}
            </div>
          </div>
        </div>
        <div className="modal-actions">
          <button className="btn btn-outline" onClick={onClose}>Cancel</button>
          <button className="btn btn-gold" onClick={onApproveAsNew}>+ Add as new guest</button>
        </div>
      </div>
    </div>
  );
}

export function DeleteConfirmModal({
  open,
  pendingDeletes,
  deleteTotalRows,
  deleteNeedsTyping,
  deleteBlocked,
  deleteConfirmText,
  onDeleteConfirmTextChange,
  safeDeleteEnabled,
  onToggleSafeDelete,
  onClose,
  onConfirm,
}) {
  if (!open || pendingDeletes.length === 0) return null;
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">
          {pendingDeletes.length === 1 ? "Delete Guest" : `Delete ${pendingDeletes.length} Guests`}
        </div>
        <p style={{ fontSize: 14, color: "var(--charcoal)", lineHeight: 1.6, marginBottom: 16 }}>
          {pendingDeletes.length === 1 ? (
            <>Permanently delete <strong>{pendingDeletes[0].name}</strong>? This removes them from all records and cannot be undone.</>
          ) : (
            <>Permanently delete <strong>{pendingDeletes.length} guests</strong>? This removes them from all records and cannot be undone.</>
          )}
        </p>
        {pendingDeletes.length > 1 && (
          <div
            style={{
              fontSize: 13, color: "var(--brown)", lineHeight: 1.6, marginBottom: 16,
              maxHeight: 140, overflowY: "auto", background: "var(--warm-white)",
              border: "1px solid rgba(201,168,76,0.2)", borderRadius: 8, padding: "10px 14px",
            }}
          >
            {pendingDeletes.map((g) => g.name).join(", ")}
          </div>
        )}
        {deleteTotalRows > pendingDeletes.length && (
          <p style={{ fontSize: 13, color: "#c0392b", lineHeight: 1.6, marginBottom: 16 }}>
            Plus-ones registered by these guests go too — {deleteTotalRows} rows in total.
            Undo restores the guests you picked, not their plus-ones.
          </p>
        )}
        {deleteNeedsTyping && (
          <div className="form-group" style={{ marginBottom: 16 }}>
            <label className="form-label">Type DELETE to confirm</label>
            <input
              className="form-input"
              value={deleteConfirmText}
              onChange={(e) => onDeleteConfirmTextChange(e.target.value)}
              placeholder="DELETE"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter" && !deleteBlocked) onConfirm();
              }}
            />
          </div>
        )}
        <label className="checkbox-label" style={{ fontSize: 12, opacity: 0.6, marginBottom: 4 }}>
          <input
            type="checkbox"
            checked={safeDeleteEnabled}
            // Bulk deletes force the typed confirmation, so the toggle is
            // inert there — disable it rather than let it lie.
            disabled={pendingDeletes.length > 1}
            onChange={(e) => onToggleSafeDelete(e.target.checked)}
          />
          Require typing DELETE
          {pendingDeletes.length > 1 && " (always on for multiple guests)"}
        </label>
        <div className="modal-actions">
          <button className="btn btn-outline" onClick={onClose}>Cancel</button>
          <button
            className="btn"
            style={{
              background: "#c0392b", color: "white",
              opacity: deleteBlocked ? 0.4 : 1,
              cursor: deleteBlocked ? "not-allowed" : "pointer",
            }}
            disabled={deleteBlocked}
            onClick={onConfirm}
          >
            {pendingDeletes.length === 1 ? "Delete" : `Delete ${pendingDeletes.length}`}
          </button>
        </div>
      </div>
    </div>
  );
}
