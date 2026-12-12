import "./globals.css";

export const metadata = { title: "TryFirst", description: "A trust gate for MCP servers: sandbox check, permission card, human approval bound to the exact version." };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="site"><div><a className="brand" href="/">TryFirst</a><span>A person approves an MCP server before an agent connects. The approval only counts for that exact version.</span></div></header>
        {children}
      </body>
    </html>
  );
}
