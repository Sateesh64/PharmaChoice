import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <main className="mx-auto flex max-w-xl flex-col items-start gap-4 p-4 pt-12">
      <h1 className="page-title">Page not found</h1>
      <p className="text-muted">The address may be wrong, or the page may have moved.</p>
      <Link to="/" className="text-link">
        Go to the home page
      </Link>
    </main>
  );
}
