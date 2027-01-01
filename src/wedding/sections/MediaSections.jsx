import { useState, useRef } from "react";
import { supabase, isDemoMode } from "../../lib/supabase.js";
import { SECTION_PHOTO_SLOTS, MAX_PHOTOS_PER_SLOT } from "../../lib/sectionPhotos.js";
import { FOCAL_POINTS } from "../../lib/heroFocalPoint.js";

export function HeroPhotoSection({ heroUrl, onHeroUrlChange, heroFocalPoint, onHeroFocalPointChange, showToast }) {
  const fileInputRef = useRef(null);
  const [uploading, setUploading] = useState(false);

  const uploadHeroImage = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showToast("Please select an image file");
      return;
    }
    if (isDemoMode || !supabase) {
      showToast("Image upload not available in demo mode");
      return;
    }
    setUploading(true);
    try {
      const ext = file.name.split(".").pop().toLowerCase();
      // Unique path per upload: a fixed path keeps the same URL, so browser/CDN serve the old image.
      const rand = Math.random().toString(36).slice(2, 8);
      const path = `hero-${Date.now()}-${rand}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from("wedding-photos")
        .upload(path, file, { upsert: true, contentType: file.type });
      if (uploadError) throw uploadError;
      const { data } = supabase.storage.from("wedding-photos").getPublicUrl(path);
      onHeroUrlChange(data.publicUrl);
      showToast("Photo uploaded!");
    } catch (err) {
      console.error("[WeddingPageTab] upload error:", err);
      showToast(`Upload failed: ${err?.message || err?.error || JSON.stringify(err)}`);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div className="wpt-card">
      <div className="wpt-card-title">Hero Photo</div>
      <div className="wpt-card-sub">
        Shown in its own space on the opening screen: beside your names on a computer,
        above them on a phone. Portrait or landscape both work, at least 1200px wide.
      </div>

      <div className="wpt-hero-row">
        {heroUrl
          ? <img src={heroUrl} alt="Hero" className="wpt-hero-preview" />
          : <div className="wpt-hero-placeholder">📸</div>
        }
        <div className="wpt-hero-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            style={{ display: "none" }}
            onChange={uploadHeroImage}
          />
          <button
            className="wpt-upload-btn"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading ? "Uploading…" : heroUrl ? "Replace photo" : "Upload photo"}
          </button>
          {heroUrl && (
            <button
              className="wpt-upload-btn"
              style={{ color: "var(--red)", borderColor: "rgba(192,57,43,0.3)" }}
              onClick={() => onHeroUrlChange("")}
            >
              Remove photo
            </button>
          )}
          <div style={{ fontSize: 12, color: "var(--brown)", opacity: 0.8, lineHeight: 1.4 }}>
            JPG or PNG · Max ~5MB · Requires Supabase storage bucket setup
          </div>
        </div>
      </div>

      {heroUrl && (
        <div className="wpt-focal">
          <label className="wpt-label">Focus / crop position</label>
          <div className="wpt-card-sub" style={{ marginBottom: 12 }}>
            The photo fills the header and is cropped to fit. Pick where to
            anchor the crop so the couple stays in frame.
          </div>
          <div
            className="wpt-focal-grid"
            role="radiogroup"
            aria-label="Hero photo focus position"
          >
            {FOCAL_POINTS.map((fp) => {
              const active = heroFocalPoint === fp.css;
              return (
                <button
                  key={fp.key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={fp.label}
                  title={fp.label}
                  className={`wpt-focal-cell${active ? " is-active" : ""}`}
                  onClick={() => onHeroFocalPointChange(fp.css)}
                >
                  <span className="wpt-focal-dot" />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function PhotoGalleriesSection({ sectionPhotos, onSectionPhotosChange, showToast }) {
  const [galleryUploading, setGalleryUploading] = useState("");
  const galleryInputs = useRef({});

  const setSlotField = (key, patch) =>
    onSectionPhotosChange((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));

  const uploadGalleryPhotos = async (key, e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    if (isDemoMode || !supabase) {
      showToast("Image upload not available in demo mode");
      return;
    }
    const existing = sectionPhotos[key]?.photos?.length || 0;
    const room = MAX_PHOTOS_PER_SLOT - existing;
    if (room <= 0) {
      showToast(`Up to ${MAX_PHOTOS_PER_SLOT} photos per section`);
      return;
    }
    setGalleryUploading(key);
    // Upload each file independently so a mid-batch failure keeps (and persists)
    // the successes rather than orphaning already-uploaded objects in the bucket.
    const uploaded = [];
    let failed = 0;
    for (const file of files.slice(0, room)) {
      if (!file.type.startsWith("image/")) continue;
      try {
        const ext = file.name.split(".").pop().toLowerCase();
        const rand = Math.random().toString(36).slice(2, 8);
        const path = `gallery/${key}/${existing + uploaded.length}-${rand}.${ext}`;
        const { error: uploadError } = await supabase.storage
          .from("wedding-photos")
          .upload(path, file, { upsert: true, contentType: file.type });
        if (uploadError) throw uploadError;
        const { data } = supabase.storage.from("wedding-photos").getPublicUrl(path);
        uploaded.push(data.publicUrl);
      } catch (err) {
        failed += 1;
        console.error("[WeddingPageTab] gallery upload error:", err);
      }
    }
    if (uploaded.length) {
      onSectionPhotosChange((prev) => ({
        ...prev,
        [key]: {
          ...prev[key],
          photos: [...prev[key].photos, ...uploaded].slice(0, MAX_PHOTOS_PER_SLOT),
        },
      }));
    }
    if (failed && uploaded.length) showToast(`${uploaded.length} uploaded, ${failed} failed`);
    else if (failed) showToast(`${failed} photo${failed > 1 ? "s" : ""} failed to upload`);
    else if (uploaded.length) showToast(`${uploaded.length} photo${uploaded.length > 1 ? "s" : ""} uploaded!`);
    setGalleryUploading("");
    if (galleryInputs.current[key]) galleryInputs.current[key].value = "";
  };

  const removeGalleryPhoto = (key, idx) =>
    onSectionPhotosChange((prev) => ({
      ...prev,
      [key]: { ...prev[key], photos: prev[key].photos.filter((_, i) => i !== idx) },
    }));

  return (
    <div className="wpt-card">
      <div className="wpt-card-title">Photo Galleries <span className="wpt-label-opt">(optional)</span></div>
      <div className="wpt-card-sub">
        Add optional photo bands between the sections of your page. Off by default to keep the
        design simple and uncluttered. Up to {MAX_PHOTOS_PER_SLOT} photos per section.
      </div>

      {SECTION_PHOTO_SLOTS.map((slot) => {
        const g = sectionPhotos[slot.key] || { enabled: false, cols: 2, photos: [] };
        const atMax = g.photos.length >= MAX_PHOTOS_PER_SLOT;
        return (
          <div key={slot.key} className="wpt-gallery-slot">
            <label className="wpt-gallery-head">
              <input
                type="checkbox"
                checked={g.enabled}
                onChange={(e) => setSlotField(slot.key, { enabled: e.target.checked })}
              />
              <span className="wpt-gallery-name">{slot.label}</span>
            </label>

            {g.enabled && (
              <div className="wpt-gallery-body">
                <div className="wpt-field" style={{ maxWidth: 160 }}>
                  <label className="wpt-label">Columns</label>
                  <select
                    className="wpt-input"
                    value={g.cols}
                    onChange={(e) => setSlotField(slot.key, { cols: Number(e.target.value) })}
                  >
                    {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </div>

                {g.photos.length > 0 && (
                  <div className="wpt-gallery-thumbs">
                    {g.photos.map((src, i) => (
                      <div key={src} className="wpt-gallery-thumb">
                        <img src={src} alt="" />
                        <button
                          type="button"
                          className="wpt-gallery-remove"
                          onClick={() => removeGalleryPhoto(slot.key, i)}
                          aria-label="Remove photo"
                        >✕</button>
                      </div>
                    ))}
                  </div>
                )}

                <input
                  ref={(el) => { galleryInputs.current[slot.key] = el; }}
                  type="file"
                  accept="image/*"
                  multiple
                  style={{ display: "none" }}
                  onChange={(e) => uploadGalleryPhotos(slot.key, e)}
                />
                <div className="wpt-gallery-actions">
                  <button
                    className="wpt-upload-btn"
                    disabled={galleryUploading === slot.key || atMax}
                    onClick={() => galleryInputs.current[slot.key]?.click()}
                  >
                    {galleryUploading === slot.key ? "Uploading…" : atMax ? "Max photos reached" : "Add photos"}
                  </button>
                  <span style={{ fontSize: 12, color: "var(--brown)", opacity: 0.8 }}>
                    {g.photos.length} / {MAX_PHOTOS_PER_SLOT} photos
                  </span>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
