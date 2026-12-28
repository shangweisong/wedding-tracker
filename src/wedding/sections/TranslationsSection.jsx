import { useState } from "react";
import { supabase } from "../../lib/supabase.js";
import { LOCALES } from "../../i18n/index.jsx";

// Locales the couple can provide content translations for (every locale except
// the English source of truth). Drives the per-language editor below.
const TRANSLATABLE_LOCALES = Object.keys(LOCALES).filter((code) => code !== "en");

export default function TranslationsSection({
  sourceFields,
  customQA,
  translations,
  onTranslationsChange,
}) {
  const [activeLocale, setActiveLocale] = useState(TRANSLATABLE_LOCALES[0]);
  const [translating, setTranslating] = useState(false);
  const [translateErr, setTranslateErr] = useState("");

  const activeTr = translations[activeLocale] || {};

  const setTrField = (key, value) =>
    onTranslationsChange((p) => ({
      ...p,
      [activeLocale]: { ...(p[activeLocale] || {}), [key]: value },
    }));

  const trFunQaValue = (id, field) => {
    const arr = Array.isArray(activeTr.fun_qa) ? activeTr.fun_qa : [];
    const found = arr.find((r) => r.id === id);
    return (found && found[field]) || "";
  };

  const setTrFunQa = (id, field, value) =>
    onTranslationsChange((p) => {
      const cur = p[activeLocale] || {};
      const arr = Array.isArray(cur.fun_qa) ? cur.fun_qa : [];
      const exists = arr.some((r) => r.id === id);
      const next = exists
        ? arr.map((r) => (r.id === id ? { ...r, [field]: value } : r))
        : [...arr, { id, q: "", answer: "", [field]: value }];
      return { ...p, [activeLocale]: { ...cur, fun_qa: next } };
    });

  const autoTranslate = async () => {
    setTranslating(true);
    setTranslateErr("");
    try {
      const items = [];
      sourceFields.forEach(({ key, en }) => {
        if (en && en.trim()) items.push({ key, text: en.trim() });
      });
      customQA.forEach((item) => {
        if (item.answer?.trim()) {
          if (item.q?.trim()) items.push({ key: `fun_qa.${item.id}.q`, text: item.q.trim() });
          items.push({ key: `fun_qa.${item.id}.answer`, text: item.answer.trim() });
        }
      });

      const { data: { session } = {} } = (await supabase?.auth.getSession()) ?? { data: {} };
      const token = session?.access_token;
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ items, source: "en", target: activeLocale }),
      });
      if (!res.ok) throw new Error(`translate request failed: ${res.status}`);
      const data = await res.json();
      const results = Array.isArray(data?.results) ? data.results : [];

      onTranslationsChange((prevAll) => {
        const prev = prevAll[activeLocale] || {};
        const next = { ...prev };
        const funQa = Array.isArray(prev.fun_qa) ? [...prev.fun_qa] : [];
        const upsertFq = (id, field, value) => {
          const idx = funQa.findIndex((r) => r.id === id);
          if (idx === -1) funQa.push({ id, q: "", answer: "", [field]: value });
          else funQa[idx] = { ...funQa[idx], [field]: value };
        };
        results.forEach(({ key, text }) => {
          if (!text || !text.trim()) return;
          const fq = key.match(/^fun_qa\.(.+)\.(q|answer)$/);
          if (fq) {
            const [, id, field] = fq;
            const existing = funQa.find((r) => r.id === id);
            if (existing && existing[field] && existing[field].trim()) return;
            upsertFq(id, field, text);
          } else {
            if (next[key] && next[key].trim()) return;
            next[key] = text;
          }
        });
        next.fun_qa = funQa;
        return { ...prevAll, [activeLocale]: next };
      });
    } catch (err) {
      console.error("[WeddingPageTab] auto-translate error:", err);
      setTranslateErr("Auto-translate failed — you can still type translations manually.");
    } finally {
      setTranslating(false);
    }
  };

  return (
    <div className="wpt-card">
      <div className="wpt-card-title">Translations</div>
      <div className="wpt-card-sub">
        These show on your public wedding page and RSVP form when a guest switches language.
        Any field left blank falls back to the English version.
      </div>

      <div
        role="tablist"
        aria-label="Translation language"
        style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 16 }}
      >
        {TRANSLATABLE_LOCALES.map((code) => {
          const active = code === activeLocale;
          return (
            <button
              key={code}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveLocale(code)}
              style={{
                border: active ? "1px solid var(--gold)" : "1px solid rgba(201,168,76,0.25)",
                background: active ? "var(--gold)" : "transparent",
                color: active ? "var(--charcoal)" : "var(--brown)",
                cursor: "pointer",
                fontSize: 13,
                fontWeight: 600,
                padding: "6px 14px",
                borderRadius: 999,
                transition: "background 0.15s, color 0.15s",
              }}
            >
              {LOCALES[code].label}
            </button>
          );
        })}
      </div>

      <div style={{ marginBottom: 16 }}>
        <button
          type="button"
          className="wpt-upload-btn"
          style={{ display: "inline-block", width: "auto" }}
          disabled={translating}
          onClick={autoTranslate}
        >
          {translating ? "Translating…" : "Auto-translate from English ↻"}
        </button>
        <div style={{ fontSize: 12, color: "var(--brown)", opacity: 0.8, lineHeight: 1.4, marginTop: 6 }}>
          Fills in blank fields only — your own edits are never overwritten.
        </div>
        {translateErr && (
          <div style={{ fontSize: 12, color: "var(--red)", marginTop: 8 }}>
            {translateErr}
          </div>
        )}
      </div>

      {sourceFields.map(({ key, label, en }) => (
        <div className="wpt-field" key={key}>
          <label className="wpt-label">{label}</label>
          {en && en.trim() ? (
            <div style={{ fontSize: 12, color: "var(--brown)", opacity: 0.8, lineHeight: 1.4, marginBottom: 6, whiteSpace: "pre-wrap" }}>
              EN: {en}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: "var(--brown)", opacity: 0.8, lineHeight: 1.4, marginBottom: 6 }}>
              EN: (empty)
            </div>
          )}
          <textarea
            className="wpt-textarea"
            style={{ minHeight: 64 }}
            value={activeTr[key] || ""}
            onChange={(e) => setTrField(key, e.target.value)}
            placeholder={`${LOCALES[activeLocale].label}…`}
          />
        </div>
      ))}

      {customQA.some((item) => item.answer?.trim()) && (
        <div style={{ marginTop: 8 }}>
          <label className="wpt-label">Fun Q&amp;A</label>
          <div className="wpt-qa-grid" style={{ marginTop: 6 }}>
            {customQA.filter((item) => item.answer?.trim()).map((item) => (
              <div key={item.id} style={{ padding: 14, background: "var(--warm-white)", borderRadius: 10, border: "1px solid rgba(201,168,76,0.15)" }}>
                <div style={{ fontSize: 12, color: "var(--brown)", opacity: 0.8, lineHeight: 1.4, marginBottom: 6, whiteSpace: "pre-wrap" }}>
                  EN Q: {item.q}
                </div>
                <input
                  className="wpt-input"
                  value={trFunQaValue(item.id, "q")}
                  onChange={(e) => setTrFunQa(item.id, "q", e.target.value)}
                  placeholder={`Question (${LOCALES[activeLocale].label})…`}
                />
                <div style={{ fontSize: 12, color: "var(--brown)", opacity: 0.8, lineHeight: 1.4, margin: "10px 0 6px", whiteSpace: "pre-wrap" }}>
                  EN A: {item.answer}
                </div>
                <textarea
                  className="wpt-input wpt-qa-answer"
                  value={trFunQaValue(item.id, "answer")}
                  onChange={(e) => setTrFunQa(item.id, "answer", e.target.value)}
                  placeholder={`Answer (${LOCALES[activeLocale].label})…`}
                  rows={3}
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
