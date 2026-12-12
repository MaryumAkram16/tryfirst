// Preview image for shared links (1200x630), drawn with next/og. Only fixed text: no check data.
import { ImageResponse } from "next/og";

export const alt = "TryFirst: check every MCP server before your agent trusts it";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OgImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72,
        background: "radial-gradient(circle at 80% 0%, #2a2366 0%, #07080c 55%)", color: "#eef0ff", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <svg width="64" height="64" viewBox="0 0 32 32"><path d="M16 4.5l9.5 3.6v7.3c0 6-4 10.6-9.5 12.6-5.5-2-9.5-6.6-9.5-12.6V8.1z" fill="#7c6cff" /><path d="M11.4 16.2l3.2 3.2 6.2-6.6" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <div style={{ fontSize: 44, fontWeight: 700 }}>TryFirst</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ fontSize: 68, fontWeight: 700, lineHeight: 1.1, maxWidth: 1000 }}>Check every MCP server before your agent trusts it</div>
          <div style={{ fontSize: 30, color: "#b8bdd6", maxWidth: 1000 }}>Sandbox run with fake secrets · claimed vs observed · a person approves the exact version</div>
        </div>
        <div style={{ display: "flex", gap: 16, fontSize: 26 }}>
          <div style={{ display: "flex", padding: "8px 18px", borderRadius: 999, background: "#3a1416", color: "#ff8a80" }}>BLOCK recommended</div>
          <div style={{ display: "flex", padding: "8px 18px", borderRadius: 999, background: "#3a2a0c", color: "#f8d38a" }}>Review warnings</div>
          <div style={{ display: "flex", padding: "8px 18px", borderRadius: 999, background: "#0f2240", color: "#9cc2ff" }}>No issues observed</div>
        </div>
      </div>
    ),
    size,
  );
}
