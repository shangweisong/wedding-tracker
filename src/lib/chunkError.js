// Detects stale-bundle / dynamic-import errors thrown when a user navigates to
// a lazy route after a fresh deploy replaces hashed asset filenames.
const CHUNK_MSG_RE =
  /Failed to fetch dynamically imported module|Importing a module script failed|Unable to preload CSS|Loading chunk .+ failed/i;

export function isChunkLoadError(error) {
  if (!error) return false;
  if (error.name === "ChunkLoadError") return true;
  const msg = typeof error.message === "string" ? error.message : "";
  return CHUNK_MSG_RE.test(msg);
}
