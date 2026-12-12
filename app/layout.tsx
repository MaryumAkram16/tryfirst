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
        <header className="site"><div><a className="brand" href="/">TryFirst</a><span>A person approves an MCP server before an agent connects. The approval only counts for that exact version.</span></div></header>
        {children}
      </body>
    </html>
  );
}
