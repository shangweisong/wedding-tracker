// Photowall moderation tab (#138) — couple-only. Lists every guest photo
// (live, hidden, and stuck-pending), with hide/unhide (direct RLS table
// update) and delete (via /api/photowall so the storage object is removed
// too). Follows the Submissions tab's list-of-rows moderation pattern.
import { useState, useEffect, useCallback } from "react";
import { sb, supabase, isDemoMode } from "../lib/supabase.js";
import { filterPhotosByUploader } from "../lib/photowall.js";
import { Icon } from "../shared/icons.jsx";
import "./PhotowallTab.css";

function formatTime(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("en-SG", {
      day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export default function PhotowallTab({ showToast }) {
  const [photos, setPhotos] = useState(null);
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState(null);
  // Two-click delete (no browser confirm dialogs in this app): the first
  // click arms the button, the second within the armed state deletes.
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const load = useCallback(async () => {
    if (isDemoMode) {
      setPhotos([]);
      return;
    }
    try {
      const rows = await sb.listPhotowallPhotos();
      setPhotos(Array.isArray(rows) ? rows : []);
    } catch {
      // Table absent on un-migrated DBs — show the empty state.
      setPhotos((prev) => prev ?? []);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    return sb.subscribeToChanges("photowall_photos", load);
  }, [load]);

  const toggleHidden = async (photo) => {
    const next = photo.status === "hidden" ? "live" : "hidden";
    setBusyId(photo.id);
    try {
      await sb.setPhotowallStatus(photo.id, next);
      // Re-fetch rather than patch locally so a concurrent poll can't briefly
      // flip the row back to its stale state.
      await load();
      showToast(next === "hidden" ? "Photo hidden from the wall" : "Photo is live again");
    } catch {
      showToast("Could not update photo — check connection");
    } finally {
      setBusyId(null);
    }
  };

  const deletePhoto = async (photo) => {
    if (confirmDeleteId !== photo.id) {
      setConfirmDeleteId(photo.id);
      return;
    }
    setConfirmDeleteId(null);
    setBusyId(photo.id);
    try {
      const { data: { session } = {} } = await supabase.auth.getSession();
      const token = session?.access_token;
      const res = await fetch("/api/photowall", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ action: "delete", photoId: photo.id }),
      });
      if (!res.ok) throw new Error(`delete failed: ${res.status}`);
      // Re-fetch (same as toggleHidden) so an in-flight poll can't briefly
      // resurrect the just-deleted row.
      await load();
      showToast("Photo deleted");
    } catch {
      showToast("Could not delete photo — check connection");
    } finally {
      setBusyId(null);
    }
  };

  if (isDemoMode) {
    return (
      <>
        <div className="empty">
          <div className="empty-icon">📸</div>
          <div className="empty-text">Photowall is not available in demo mode</div>
          <div className="empty-sub">Connect Supabase and a photo storage provider to collect guest photos.</div>
        </div>
      </>
    );
  }

  const filtered = filterPhotosByUploader(photos, search);

  return (
    <>
      {!photos || photos.length === 0 ? (
        <div className="empty">
          <div className="empty-icon">📸</div>
          <div className="empty-text">No guest photos yet</div>
          <div className="empty-sub">
            Enable the photowall (and set its PIN) in Wedding Setup, then share the PIN with
            your guests — their photos land here and on the wedding page.
          </div>
        </div>
      ) : (
        <>
          <div className="search-wrap" style={{ marginBottom: 14 }}>
            <Icon.Search />
            <input
              className="search-input"
              placeholder="Search by guest name…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {filtered.length === 0 ? (
            <div className="empty">
              <div className="empty-icon">📸</div>
              <div className="empty-text">No photos match</div>
              <div className="empty-sub">Try a different guest name</div>
            </div>
          ) : (
            <div className="pw-admin-list">
              {filtered.map((p) => (
                <div key={p.id} className={`pw-admin-row is-${p.status}`}>
                  {p.public_url ? (
                    <a href={p.public_url} target="_blank" rel="noopener noreferrer">
                      <img className="pw-admin-thumb" src={p.public_url} alt="" loading="lazy" />
                    </a>
                  ) : (
                    <div className="pw-admin-thumb" />
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="pw-admin-caption">{p.caption || <em>No caption</em>}</div>
                    <div className="pw-admin-meta">
                      {p.uploader_name || "Anonymous"} · {formatTime(p.created_at)}
                    </div>
                  </div>
                  <span className={`pw-admin-status ${p.status}`}>{p.status}</span>
                  <div className="pw-admin-actions">
                    {p.status !== "pending" && (
                      <button
                        className="btn btn-outline btn-sm"
                        disabled={busyId === p.id}
                        onClick={() => toggleHidden(p)}
                      >
                        {p.status === "hidden" ? "Unhide" : "Hide"}
                      </button>
                    )}
                    <button
                      className={`btn btn-sm ${confirmDeleteId === p.id ? "btn-gold" : "btn-outline"}`}
                      disabled={busyId === p.id}
                      onClick={() => deletePhoto(p)}
                      onBlur={() => setConfirmDeleteId((id) => (id === p.id ? null : id))}
                      title={confirmDeleteId === p.id ? "Removes the photo and its file permanently" : undefined}
                    >
                      {confirmDeleteId === p.id ? "Really delete?" : "Delete"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
