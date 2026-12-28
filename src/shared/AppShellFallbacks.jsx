import { Component } from "react";
import { Link } from "react-router-dom";
import { isChunkLoadError } from "../lib/chunkError.js";

const wrapStyle = {
  minHeight: "100svh",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  padding: "32px 20px",
  textAlign: "center",
  background: "#faf7f2",
  color: "#2c2416",
  fontFamily: "'DM Sans', system-ui, sans-serif",
};

const cardStyle = {
  maxWidth: "420px",
  width: "100%",
  background: "#ffffff",
  borderRadius: "16px",
  padding: "32px 28px",
  border: "1.5px solid rgba(201,168,76,0.22)",
  boxShadow: "0 8px 32px rgba(44,36,22,0.08)",
};

const titleStyle = {
  fontFamily: "'Cormorant Garamond', Georgia, serif",
  fontSize: "28px",
  fontWeight: 500,
  color: "#2c2416",
  margin: "0 0 10px",
};

const descStyle = {
  fontSize: "14px",
  lineHeight: 1.6,
  color: "#5c4a2a",
  margin: "0 0 22px",
};

const primaryBtnStyle = {
  display: "inline-block",
  padding: "10px 22px",
  borderRadius: "8px",
  border: "none",
  background: "#8a6526",
  color: "#ffffff",
  fontSize: "14px",
  fontWeight: 500,
  cursor: "pointer",
  textDecoration: "none",
  fontFamily: "inherit",
};

const secondaryLinkStyle = {
  display: "inline-block",
  padding: "10px 18px",
  borderRadius: "8px",
  border: "1px solid rgba(201,168,76,0.4)",
  background: "transparent",
  color: "#5c4a2a",
  fontSize: "14px",
  textDecoration: "none",
  fontFamily: "inherit",
};

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("[ErrorBoundary]", error, info?.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const staleChunk = isChunkLoadError(error);
    return (
      <div style={wrapStyle} role="alert">
        <div style={cardStyle}>
          <h1 style={titleStyle}>
            {staleChunk ? "App updated" : "Something went wrong"}
          </h1>
          <p style={descStyle}>
            {staleChunk
              ? "A newer version of this page was just published. Reload to load the latest version."
              : "An unexpected error occurred while rendering this page. Reloading usually clears it up."}
          </p>
          <div style={{ display: "flex", gap: "10px", justifyContent: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              style={primaryBtnStyle}
              onClick={() => window.location.reload()}
            >
              Reload page
            </button>
            <a href="/" style={secondaryLinkStyle}>
              Go home
            </a>
          </div>
        </div>
      </div>
    );
  }
}

export function PageLoader() {
  return (
    <div style={wrapStyle} role="status" aria-live="polite">
      <div
        style={{
          fontFamily: "'Cormorant Garamond', Georgia, serif",
          fontSize: "20px",
          color: "#8a6526",
          letterSpacing: "0.08em",
        }}
      >
        Loading…
      </div>
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div style={wrapStyle}>
      <div style={cardStyle}>
        <div style={{ fontSize: "12px", letterSpacing: "0.18em", textTransform: "uppercase", color: "#8a6526", marginBottom: "8px" }}>
          404
        </div>
        <h1 style={titleStyle}>Page not found</h1>
        <p style={descStyle}>
          We couldn&apos;t find the page you&apos;re looking for. Check your invitation link or head back to the home page.
        </p>
        <Link to="/" style={primaryBtnStyle}>
          Go to Home
        </Link>
      </div>
    </div>
  );
}
