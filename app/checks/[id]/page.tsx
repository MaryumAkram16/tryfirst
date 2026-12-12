// Placeholder until Phase 3 builds the permission card and the passcode-protected Approve/Block page.
export default async function CheckPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (<main><h1>Check {id.replace(/[^0-9a-f-]/gi, "")}</h1><p>The approval page arrives in Phase 3.</p></main>);
}
