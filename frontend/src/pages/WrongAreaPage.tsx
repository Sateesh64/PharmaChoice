import { Link } from 'react-router-dom';

export function WrongAreaPage({ dashboardPath }: { dashboardPath: string }) {
  return (
    <main className="mx-auto flex max-w-xl flex-col items-start gap-4 p-4 pt-12">
      <h1 className="page-title">This area is not for your account</h1>
      <p className="text-muted">You are signed in with a different kind of account.</p>
      <Link to={dashboardPath} replace className="text-link">
        Go to my dashboard
      </Link>
    </main>
  );
}
