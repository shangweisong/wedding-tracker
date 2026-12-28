// Backwards-compatible check for legacy `/#pay` QR codes / bookmarks (#114).
export function shouldRedirectToPay(hash, angbaoEnabled) {
  if (!angbaoEnabled || typeof hash !== "string") return false;
  return hash.replace(/^#\/?/, "") === "pay";
}
