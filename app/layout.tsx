export const metadata = { title: "TryFirst", description: "A trust gate for MCP servers." };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body style={{ fontFamily: "system-ui, sans-serif", maxWidth: 760, margin: "40px auto", padding: "0 16px" }}>{children}</body></html>);
}
