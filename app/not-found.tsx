// Any other unknown path.
export const metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <main id="main">
      <h1>Page not found</h1>
      <p className="lead">This page does not exist.</p>
      <p><a href="/">Go to the TryFirst home page</a> · <a href="/#demo">See recent checks</a></p>
    </main>
  );
}
