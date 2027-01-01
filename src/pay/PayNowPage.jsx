import { useState, useEffect } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { buildPayNowPayload, normalizeMobile } from "../paynow.js";
import { sb, isDemoMode, supabase } from "../lib/supabase.js";
import { cleanName, cleanAmount, MAX_ANGBAO } from "../lib/validation.js";
import CoupleName from "../shared/CoupleName.jsx";
import { publishedWeddingPath } from "../lib/invite.js";
import { resolvePublicTheme } from "../lib/publicTheme.js";
import { DoubleHappiness, LeafSprigs } from "../shared/ThemeArt.jsx";
import "../shared/theme.css";
import "./PayNowPage.css";

// Public ang-bao page — intentionally no auth check. Extracted from AdminApp
// into its own lazy route (#114) so guests scanning the PayNow QR don't
// download the admin dashboard bundle.
const PAYNOW_MOBILE = import.meta.env.VITE_PAYNOW_MOBILE || "";
const PAYNOW_NAME = import.meta.env.VITE_PAYNOW_NAME || "";
const ANGBAO_ENABLED = import.meta.env.VITE_ENABLE_ANGBAO !== "false";

const QUICK_AMOUNTS = [20, 50, 88, 168, 288];
const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
const RECEIPT_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
];

const DEMO_WEDDING = {
  bride_name: "Siew Yong",
  groom_name: "Wei Ming",
  name_order: "bride_first",
  slug: "siew-yong-and-wei-ming",
  is_published: true,
};

export default function PayNowPage() {
  const navigate = useNavigate();
  // Guest pages pass where they sent the guest from ("" hides the button).
  // Direct QR scans have no state.back — send them to the published wedding page
  // rather than the admin login at "/".
  const stateBack = useLocation().state?.back;
  const [wedding, setWedding] = useState(isDemoMode ? DEMO_WEDDING : null);
  const [amountText, setAmountText] = useState("");
  const [guestName, setGuestName] = useState("");
  const [receiptFile, setReceiptFile] = useState(null);
  const [uploadState, setUploadState] = useState("idle"); // idle | sending | done | error
  const [uploadError, setUploadError] = useState("");

  useEffect(() => {
    if (!ANGBAO_ENABLED || isDemoMode) return;
    let cancelled = false;
    sb.rpc("get_wedding_config", {})
      .then((rows) => {
        if (!cancelled && Array.isArray(rows) && rows.length) setWedding(rows[0]);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  if (!ANGBAO_ENABLED) {
    return <Navigate to="/" replace />;
  }

  const configured = !!normalizeMobile(PAYNOW_MOBILE);
  const rawAmount = parseFloat(amountText);
  const tooLarge = Number.isFinite(rawAmount) && rawAmount > MAX_ANGBAO;
  const amount = cleanAmount(amountText); // 0 when invalid / empty
  const payload = configured && !tooLarge && amount > 0
    ? buildPayNowPayload({ mobile: PAYNOW_MOBILE, amount, merchantName: PAYNOW_NAME, editable: false })
    : "";

  const dbEnabled = !!supabase;
  const sitePath = publishedWeddingPath(wedding);
  const { theme, style: themeStyle } = resolvePublicTheme(wedding);

  const submitReceipt = async () => {
    const nm = cleanName(guestName);
    if (!nm) { setUploadError("Please enter your name."); return; }
    if (!receiptFile) { setUploadError("Please choose your receipt file."); return; }
    if (receiptFile.size > MAX_RECEIPT_BYTES) { setUploadError("That file is too large (max 5 MB)."); return; }
    if (!RECEIPT_TYPES.includes(receiptFile.type)) { setUploadError("Please upload an image or PDF."); return; }
    setUploadState("sending");
    setUploadError("");
    try {
      const ext = (receiptFile.name.split(".").pop() || "dat").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8);
      const path = `${crypto.randomUUID()}.${ext || "dat"}`;
      const up = await supabase.storage.from("receipts").upload(path, receiptFile, {
        contentType: receiptFile.type, upsert: false,
      });
      if (up.error) throw up.error;
      const ins = await supabase.from("submissions").insert({
        guest_name: nm, claimed_amount: amount, receipt_path: path,
      });
      if (ins.error) throw ins.error;
      setUploadState("done");
    } catch {
      setUploadState("error");
      setUploadError("Upload failed — please just show your receipt to reception instead.");
    }
  };

  return (
    <main className="pay-screen" data-theme={theme} style={themeStyle}>
      {theme === "garden" && <LeafSprigs />}
      <header className="pay-head">
        {theme === "chinese" && <DoubleHappiness />}
        <h1 className="pay-logo"><CoupleName wedding={wedding} fallback="Send a gift" /></h1>
        <p className="pay-sub">Send a gift with PayNow</p>
      </header>

      <div className="pay-box">
        {!configured ? (
          <div className="pay-hint">
            PayNow isn’t set up yet. The couple needs to add their PayNow mobile
            number before gifts can be sent here.
          </div>
        ) : (
          <>
            <label className="pay-label" htmlFor="pay-amount-input">Gift amount (S$)</label>

            <input
              id="pay-amount-input"
              className="pay-amount-input"
              type="number"
              inputMode="decimal"
              min="1"
              step="1"
              autoFocus
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              placeholder="88"
            />

            <div className="pay-quick">
              {QUICK_AMOUNTS.map((a) => (
                <button key={a} type="button" aria-pressed={amount === a} onClick={() => setAmountText(String(a))}>
                  ${a}
                </button>
              ))}
            </div>

            <div className="pay-error" role="alert">{tooLarge ? "That amount is too large." : ""}</div>

            {payload ? (
              <>
                <div className="pay-qr">
                  <QRCodeSVG title="PayNow QR code" value={payload} size={224} level="M" marginSize={0} />
                </div>
                <div className="pay-qr-meta">
                  <div className="pay-qr-amount">S${amount.toFixed(2)}</div>
                  {PAYNOW_NAME && <div className="pay-qr-to">to {PAYNOW_NAME}</div>}
                </div>
                <div className="pay-hint">
                  Scan this in your banking app. The amount is filled in for you.
                </div>
              </>
            ) : (
              <div className="pay-hint">
                Enter an amount to get your PayNow QR code.
              </div>
            )}

            {dbEnabled && (
              <div className="pay-upload">
                <div className="pay-upload-title">Already paid?</div>
                <div className="pay-hint">
                  Optional — upload your transfer receipt so reception can confirm
                  your lucky-draw number faster. You can skip this and simply show
                  your receipt in person.
                </div>

                {uploadState === "done" ? (
                  <div className="pay-upload-done">
                    ✓ Thanks, {cleanName(guestName)}! Reception will confirm your
                    lucky-draw number shortly.
                  </div>
                ) : (
                  <>
                    <input
                      className="pay-input"
                      type="text"
                      aria-label="Your name"
                      placeholder="Your name (as on the guest list)"
                      value={guestName}
                      onChange={(e) => { setGuestName(e.target.value); setUploadError(""); }}
                    />
                    <input
                      className="pay-file"
                      aria-label="Transfer receipt"
                      type="file"
                      accept="image/*,application/pdf"
                      onChange={(e) => { setReceiptFile(e.target.files?.[0] || null); setUploadError(""); }}
                    />
                    <div className="pay-error" role="alert">{uploadError}</div>
                    <button
                      type="button"
                      className="pay-submit"
                      onClick={submitReceipt}
                      disabled={uploadState === "sending"}
                    >
                      {uploadState === "sending" ? "Uploading…" : "Upload receipt"}
                    </button>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {stateBack !== undefined ? (
        stateBack ? <button type="button" className="pay-back" onClick={() => navigate(stateBack)}>← Back</button> : null
      ) : sitePath ? (
        <Link className="pay-back" to={sitePath}>← Back to wedding page</Link>
      ) : (
        <button type="button" className="pay-back" onClick={() => navigate("/")}>← Back</button>
      )}
    </main>
  );
}
