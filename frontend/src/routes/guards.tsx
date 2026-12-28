import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { ErrorState } from '../components/common/ErrorState';
import { Skeleton } from '../components/common/Skeleton';
import { useAuth } from '../context/AuthContext';
import type { Role } from '../types/auth';
import { WrongAreaPage } from '../pages/WrongAreaPage';

/** Shows a role's pages only to that role. The API checks again on every request, so this is for convenience, not security. */
export function RoleRoute({ role }: { role: Role }) {
  const { state, retry } = useAuth();
  const location = useLocation();
  if (state.status === 'loading') {
    return (
      <main className="mx-auto max-w-xl p-4 pt-12">
        <Skeleton lines={4} label="Opening your dashboard" />
      </main>
    );
  }
  if (state.status === 'failed') {
    return (
      <main className="mx-auto max-w-xl p-4 pt-12">
        <ErrorState error={state.error} onRetry={retry} />
      </main>
    );
  }
  if (state.status === 'signedOut') return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!state.user.roles.includes(role)) return <WrongAreaPage dashboardPath={state.dashboardPath} />;
  return <Outlet />;
}

/** Sends people who are already signed in to their dashboard, or back to the page they first asked for. */
export function GuestRoute() {
  const { state } = useAuth();
  const from = (useLocation().state as { from?: string } | null)?.from;
  if (state.status !== 'signedIn') return <Outlet />;
  const ownArea = state.user.roles.some((role) => from?.startsWith(`/${role}/`));
  return <Navigate to={from && ownArea ? from : state.dashboardPath} replace />;
}
