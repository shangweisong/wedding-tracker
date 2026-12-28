import "./MilestoneEditor.css";

export default function MilestoneEditor({ milestones, onChange }) {
  const addMilestone = () => {
    onChange([...milestones, { _key: crypto.randomUUID(), label: "Payment", amount: "", due_date: "", paid: false }]);
  };

  const update = (idx, field, value) => {
    onChange(milestones.map((m, i) => (i === idx ? { ...m, [field]: value } : m)));
  };

  const remove = (idx) => {
    onChange(milestones.filter((_, i) => i !== idx));
  };

  return (
    <>
      <div className="milestone-editor">
        {milestones.length > 0 && (
          <div className="milestone-header">
            <span>Label</span>
            <span>Amount ($)</span>
            <span>Due date</span>
            <span style={{ textAlign: "center" }}>Paid</span>
            <span />
          </div>
        )}
        {milestones.map((m, idx) => (
          <div key={m._key ?? idx} className="milestone-row">
            <input
              className="form-input"
              style={{ fontSize: 13, padding: "7px 10px" }}
              placeholder="e.g. Deposit"
              value={m.label}
              onChange={(e) => update(idx, "label", e.target.value)}
            />
            <input
              className="form-input"
              style={{ fontSize: 13, padding: "7px 10px" }}
              type="number"
              min="0"
              placeholder="0"
              value={m.amount}
              onChange={(e) => update(idx, "amount", e.target.value)}
            />
            <input
              className="form-input"
              style={{ fontSize: 13, padding: "7px 10px" }}
              type="date"
              value={m.due_date}
              onChange={(e) => update(idx, "due_date", e.target.value)}
            />
            <div className="milestone-paid-check">
              <input
                type="checkbox"
                title="Mark as paid"
                checked={m.paid}
                onChange={(e) => update(idx, "paid", e.target.checked)}
              />
            </div>
            <button
              type="button"
              className="milestone-del-btn"
              onClick={() => remove(idx)}
              title="Remove milestone"
            >
              ×
            </button>
          </div>
        ))}
        <button type="button" className="milestone-add-btn" onClick={addMilestone}>
          + Add milestone
        </button>
      </div>
    </>
  );
}
