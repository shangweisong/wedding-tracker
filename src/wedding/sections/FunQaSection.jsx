export default function FunQaSection({ customQA, onChange }) {
  return (
    <div className="wpt-card">
      <div className="wpt-card-title">Fun Facts About You</div>
      <div className="wpt-card-sub">
        Customise the questions and answers your guests will see. Leave the answer blank to hide a question.
      </div>
      <div className="wpt-qa-grid">
        {customQA.map((item, idx) => (
          <div key={item.id} className="wpt-qa-item">
            <input
              className="wpt-input"
              value={item.q}
              onChange={(e) => onChange((prev) =>
                prev.map((r, i) => (i === idx ? { ...r, q: e.target.value } : r))
              )}
              placeholder="Your question…"
            />
            <textarea
              className="wpt-input wpt-qa-answer"
              value={item.answer}
              onChange={(e) => onChange((prev) =>
                prev.map((r, i) => (i === idx ? { ...r, answer: e.target.value } : r))
              )}
              placeholder="Your answer…"
              rows={3}
            />
            <button
              type="button"
              className="wpt-qa-delete"
              onClick={() => onChange((prev) => prev.filter((_, i) => i !== idx))}
              aria-label="Remove question"
            >
              ✕
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        className="wpt-qa-add"
        onClick={() => onChange((prev) => [
          ...prev,
          { id: `custom_${Date.now()}`, q: "", answer: "" },
        ])}
      >
        + Add question
      </button>
    </div>
  );
}
