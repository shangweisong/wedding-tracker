import { useState, useEffect } from "react";
import { sb } from "../lib/supabase.js";
import FieldError from "./FieldError.jsx";
import { useLocale } from "../i18n/index.jsx";

// Handles all four RSVP name input modes:
// 1. urlToken present -> read-only pre-filled from DB
// 2. selectedToken set -> read-only after guest picks from search list; × to re-search
// 3. isDemoMode or openMode -> free-text
// 4. Neither -> debounced search-and-select combobox dropdown
export default function NameSearchField({
  isDemoMode,
  openMode,
  activeToken,
  selectedToken,
  name,
  onNameChange,
  nameQuery,
  onNameQueryChange,
  onSelectGuest,
  onClearSelection,
  onClearError,
  error,
}) {
  const { t } = useLocale();
  const [nameResults, setNameResults] = useState([]);
  const [nameSearching, setNameSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [retries, setRetries] = useState(0);
  const [suggestionFocus, setSuggestionFocus] = useState(-1);

  // Debounced name search — fires when guest types in the no-token name field.
  // Never in open mode: the whole point is that names are not cross-checked.
  useEffect(() => {
    if (activeToken || isDemoMode || openMode || nameQuery.trim().length < 2) return;
    let stale = false; // a slow answer must not replace a newer one
    const timer = setTimeout(async () => {
      setNameSearching(true);
      try {
        const rows = await sb.rpc("find_guest_by_name", { p_name: nameQuery.trim() });
        if (stale) return;
        setNameResults(Array.isArray(rows) ? rows : []);
        setSearchFailed(false);
      } catch {
        if (stale) return;
        setNameResults([]);
        setSearchFailed(true);
      } finally {
        if (!stale) setNameSearching(false);
      }
    }, 300);
    return () => { stale = true; clearTimeout(timer); };
  }, [nameQuery, activeToken, isDemoMode, openMode, retries]);

  const showSuggestions = !activeToken && !isDemoMode && !openMode && nameQuery.trim().length >= 2;

  return (
    <div className="rsvp-field">
      <label className="rsvp-label" htmlFor="rsvp-name">{t("rsvp.name.label")}</label>

      {isDemoMode || openMode ? (
        <input
          id="rsvp-name"
          className="rsvp-input"
          placeholder={t("rsvp.name.placeholder")}
          value={name}
          onChange={(e) => { onNameChange(e.target.value); onClearError(); }}
          autoFocus
        />
      ) : activeToken ? (
        <div className={selectedToken ? "rsvp-name-selected" : ""}>
          <input
          id="rsvp-name"
            className="rsvp-input"
            value={name}
            readOnly
            style={{ opacity: 0.7, cursor: "default", paddingRight: selectedToken ? 36 : undefined }}
          />
          {selectedToken && (
            <button type="button" className="rsvp-name-clear" onClick={onClearSelection} aria-label={t("rsvp.name.clearAria")}>
              ×
            </button>
          )}
        </div>
      ) : (
        <div className="rsvp-name-wrap">
          <input
          id="rsvp-name"
            className="rsvp-input"
            placeholder={t("rsvp.name.searchPlaceholder")}
            value={nameQuery}
            onChange={(e) => { onNameQueryChange(e.target.value); onClearError(); setSuggestionFocus(-1); }}
            autoFocus
            autoComplete="off"
            role="combobox"
            aria-expanded={showSuggestions && nameResults.length > 0}
            aria-autocomplete="list"
            aria-activedescendant={suggestionFocus >= 0 ? `rsvp-suggestion-${suggestionFocus}` : undefined}
            onKeyDown={(e) => {
              if (!showSuggestions || nameResults.length === 0) return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSuggestionFocus((i) => Math.min(i + 1, nameResults.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSuggestionFocus((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter" && suggestionFocus >= 0) {
                e.preventDefault();
                onSelectGuest(nameResults[suggestionFocus]);
                setSuggestionFocus(-1);
              } else if (e.key === "Escape") {
                setSuggestionFocus(-1);
              }
            }}
          />
          {showSuggestions && nameSearching && (
            <div className="rsvp-suggestions" role="listbox">
              <div className="rsvp-suggestion-empty">{t("rsvp.searching")}</div>
            </div>
          )}
          {showSuggestions && !nameSearching && nameResults.length > 0 && (
            <div className="rsvp-suggestions" role="listbox">
              {nameResults.map((r, i) => (
                <div
                  key={r.id}
                  id={`rsvp-suggestion-${i}`}
                  className={`rsvp-suggestion-item${suggestionFocus === i ? " focused" : ""}`}
                  role="option"
                  aria-selected={suggestionFocus === i}
                  onMouseDown={(e) => { e.preventDefault(); onSelectGuest(r); }}
                  onMouseEnter={() => setSuggestionFocus(i)}
                >
                  {r.name}
                </div>
              ))}
            </div>
          )}
          {showSuggestions && !nameSearching && !searchFailed && nameResults.length === 0 && (
            <div className="rsvp-suggestions" role="listbox">
              <div className="rsvp-suggestion-empty">{t("rsvp.noMatch")}</div>
            </div>
          )}
          {showSuggestions && !nameSearching && searchFailed && (
            <div className="rsvp-suggestions rsvp-search-failed" role="alert">
              {t("rsvp.searchFailed")}
              <button type="button" onClick={() => { setNameSearching(true); setRetries((n) => n + 1); }}>
                {t("rsvp.searchRetry")}
              </button>
            </div>
          )}
        </div>
      )}
      <FieldError error={error} field="name" />
    </div>
  );
}
