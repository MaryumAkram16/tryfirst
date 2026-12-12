// Shown for a check ID that does not exist or is not a valid ID.
export const metadata = { title: "Check not found", robots: { index: false } };

export default function CheckNotFound() {
  return (
    <main id="main">
      <h1>Check not found</h1>
      <p className="lead">There is no TryFirst check with this ID. The link may be mistyped or cut off: a check ID looks like <code>61286ffa-90bc-4605-a5e0-6adf8ed7c76c</code>.</p>
      <div className="box">
        <h2 style={{ marginTop: 0 }}>What you can do</h2>
        <ul>
          <li><a href="/#demo">Open the recent checks</a> on the home page and pick the one you want.</li>
          <li><a href="/#own">Run a new check</a> of a built-in test server or a public npm package.</li>
          <li>Agents: call <code>check_server</code> again, then <code>get_report</code> with the new <code>check_id</code>.</li>
        </ul>
      </div>
    </main>
  );
}
