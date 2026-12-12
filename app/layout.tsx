import type { Metadata, Viewport } from "next";
import "./globals.css";

const DESCRIPTION = "Check every MCP server before your agent trusts it: a sandbox run with fake secrets, a permission card of claimed vs observed behaviour, and a person who approves that exact version.";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.TRYFIRST_PUBLIC_URL ?? "http://localhost:3000"),
  title: { default: "TryFirst: a trust gate for MCP servers", template: "%s · TryFirst" },
  description: DESCRIPTION,
  applicationName: "TryFirst",
  openGraph: { type: "website", siteName: "TryFirst", title: "TryFirst: a trust gate for MCP servers", description: DESCRIPTION, url: "/" },
  twitter: { card: "summary_large_image", title: "TryFirst: a trust gate for MCP servers", description: DESCRIPTION },
};

export const viewport: Viewport = { themeColor: "#07080c" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">Skip to content</a>
        {/* Same bar as the landing page nav (hidden on the landing page, which has its own). */}
        <header className="site">
          <div className="bar">
            <a className="brand" href="/" aria-label="TryFirst home">
              <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
                <defs><linearGradient id="lg-site" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#a99fff" /><stop offset="1" stopColor="#7c6cff" /></linearGradient></defs>
                <path d="M12 2.5l7.5 3.2v6.1c0 4.7-3.2 8.2-7.5 9.7-4.3-1.5-7.5-5-7.5-9.7V5.7L12 2.5z" fill="url(#lg-site)" />
                <path d="M8.5 12.2l2.4 2.4 4.6-4.8" fill="none" stroke="#0b0c12" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              TryFirst
            </a>
            <nav aria-label="Site">
              <a href="/#how">How it works</a>
              <a href="/#demo">Recent checks</a>
              <a href="/#connect">Connect</a>
              <a href="https://github.com/MaryumAkram16/tryfirst" target="_blank" rel="noopener noreferrer">GitHub</a>
            </nav>
            <a className="btn primary cta" href="/#demo">Run a check</a>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
