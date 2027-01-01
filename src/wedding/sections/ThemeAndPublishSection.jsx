import { useState, useRef } from "react";
import { Sparkle } from "@phosphor-icons/react";
import { supabase, isDemoMode } from "../../lib/supabase.js";
import { isCompleteThemeTokens } from "../../lib/themeTokens.js";

// Read a File as a base64 string (without the data: URL prefix) for the vision API.
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result);
      const comma = res.indexOf(",");
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

const PRESET_THEMES = [
  { id: "minimal", name: "Minimal",     sub: "Large type",    swatch: "linear-gradient(135deg,#fbfaf7 60%,#1d1a14 60%)" },
  { id: "garden",  name: "Garden",      sub: "Forest & sage", swatch: "linear-gradient(135deg,#f1f7ed 60%,#3d6b2a 60%)" },
  { id: "chinese", name: "Traditional", sub: "Red & gold",    swatch: "linear-gradient(135deg,#8f0d12 60%,#e9c766 60%)" },
];

export function ThemeSection({ pageTheme, onPageThemeChange, themeTokens, onThemeTokensChange, showToast }) {
  const [generatingTheme, setGeneratingTheme] = useState(false);
  const [themeErr, setThemeErr] = useState("");
  const themeFileInputRef = useRef(null);

  // AI theme generation from an uploaded image (#60)
  const generateThemeFromImage = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setThemeErr("Please select an image file");
      return;
    }
    if (isDemoMode || !supabase) {
      setThemeErr("Theme generation is not available in demo mode");
      return;
    }
    setGeneratingTheme(true);
    setThemeErr("");
    try {
      const imageBase64 = await fileToBase64(file);
      const { data: { session } = {} } = await supabase.auth.getSession();
      const token = session?.access_token;
      const res = await fetch("/api/generate-theme", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ imageBase64, mimeType: file.type }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `request failed: ${res.status}`);
      }
      const data = await res.json();
      if (data?.tokens && isCompleteThemeTokens(data.tokens)) {
        onThemeTokensChange(data.tokens);
        onPageThemeChange("custom");
        showToast("Theme generated from your image!");
      } else {
        throw new Error("no usable palette returned");
      }
    } catch (err) {
      console.error("[WeddingPageTab] generate-theme error:", err);
      setThemeErr("Theme generation failed — try another image or pick a preset below.");
    } finally {
      setGeneratingTheme(false);
      if (themeFileInputRef.current) themeFileInputRef.current.value = "";
    }
  };

  return (
    <div className="wpt-card">
      <div className="wpt-card-title">Page Theme</div>
      <div className="wpt-card-sub">
        Applies to your wedding page, RSVP form, PayNow page and shared runsheet.
      </div>
      <div className="wpt-theme-grid">
        {PRESET_THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`wpt-theme-opt${pageTheme === t.id ? " active" : ""}`}
            onClick={() => onPageThemeChange(t.id)}
          >
            <div className="wpt-theme-swatch" style={{ background: t.swatch }} />
            <div className="wpt-theme-name">{t.name}</div>
            <div className="wpt-theme-sub">{t.sub}</div>
          </button>
        ))}
        {isCompleteThemeTokens(themeTokens) && (
          <button
            type="button"
            className={`wpt-theme-opt${pageTheme === "custom" ? " active" : ""}`}
            onClick={() => onPageThemeChange("custom")}
          >
            <div
              className="wpt-theme-swatch"
              style={{ background: `linear-gradient(135deg, ${themeTokens.accentDark} 0%, ${themeTokens.heading} 60%, ${themeTokens.accent} 100%)` }}
            />
            <div className="wpt-theme-name">Custom</div>
            <div className="wpt-theme-sub">From your image</div>
          </button>
        )}
      </div>

      {/* AI theme from an uploaded image (#60) */}
      <div style={{ marginTop: 16, paddingTop: 16, borderTop: "1px solid rgba(201,168,76,0.15)" }}>
        <input
          ref={themeFileInputRef}
          type="file"
          accept="image/*"
          onChange={generateThemeFromImage}
          style={{ display: "none" }}
        />
        <button
          type="button"
          className="wpt-upload-btn"
          style={{ display: "inline-block", width: "auto" }}
          disabled={generatingTheme}
          onClick={() => themeFileInputRef.current?.click()}
        >
          {generatingTheme ? "Generating…" : <><Sparkle aria-hidden="true" /> Generate theme from an image</>}
        </button>
        <div style={{ fontSize: 12, color: "var(--brown)", opacity: 0.8, lineHeight: 1.4, marginTop: 6 }}>
          Upload a photo (your flowers, invite, venue…) and AI derives a matching color palette.
          Applied as the “Custom” theme above — you can always switch back to a preset.
        </div>
        {themeErr && (
          <div style={{ fontSize: 12, color: "var(--red)", marginTop: 8 }}>{themeErr}</div>
        )}
      </div>
    </div>
  );
}

export function PublishSection({
  isPublished,
  onIsPublishedChange,
  slug,
  pageUrl,
  enableFunRsvpOptions,
  onEnableFunRsvpOptionsChange,
}) {
  return (
    <div className="wpt-card">
      <div className="wpt-card-title">Publish Settings</div>
      <div className="wpt-card-sub">
        Once published, guests can find and view your wedding page.
        You can unpublish at any time.
      </div>

      <div className="wpt-publish-row">
        <div className="wpt-publish-info">
          <div className="wpt-publish-title">
            {isPublished ? "Page is published" : "Page is not published"}
          </div>
          <div className="wpt-publish-desc">
            {isPublished
              ? "Your wedding page is live and visible to anyone with the link."
              : "Your page is in preview mode — only you can see it."}
          </div>
        </div>
        <label className="wpt-toggle">
          <input
            type="checkbox"
            aria-label="Publish wedding page"
            checked={isPublished}
            onChange={(e) => onIsPublishedChange(e.target.checked)}
          />
          <div className="wpt-toggle-track" />
          <div className="wpt-toggle-thumb" />
        </label>
      </div>

      {isPublished && slug && (
        <div className="wpt-published-badge">
          ✓ Live at &nbsp;<a href={`/wedding/${slug}`} target="_blank" rel="noopener noreferrer" style={{ color: "inherit" }}>{pageUrl}</a>
        </div>
      )}

      <div className="wpt-publish-row">
        <div className="wpt-publish-info">
          <div className="wpt-publish-title">
            Fun RSVP options {enableFunRsvpOptions ? "on" : "off"}
          </div>
          <div className="wpt-publish-desc">
            Adds playful choices to the RSVP form: “It&apos;s complicated 😅” under how
            guests know you, and “😏 It&apos;s a secret” under friend type. Off by default.
          </div>
        </div>
        <label className="wpt-toggle">
          <input
            type="checkbox"
            aria-label="Enable fun RSVP options"
            checked={enableFunRsvpOptions}
            onChange={(e) => onEnableFunRsvpOptionsChange(e.target.checked)}
          />
          <div className="wpt-toggle-track" />
          <div className="wpt-toggle-thumb" />
        </label>
      </div>
    </div>
  );
}
