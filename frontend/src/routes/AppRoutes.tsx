import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { Skeleton } from '../components/common/Skeleton';
import { AuthLayout } from '../layouts/AuthLayout';
import { HomePage } from '../pages/HomePage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { roles } from '../types/auth';
import { GuestRoute, RoleRoute } from './guards';

// Loaded when they are opened, so that the first page appears quickly on a slow phone.
const ForgotPasswordPage = lazy(() => import('../pages/auth/ForgotPasswordPage').then((page) => ({ default: page.ForgotPasswordPage })));
const InvitationPage = lazy(() => import('../pages/auth/InvitationPage').then((page) => ({ default: page.InvitationPage })));
const LoginPage = lazy(() => import('../pages/auth/LoginPage').then((page) => ({ default: page.LoginPage })));
const RegisterPage = lazy(() => import('../pages/auth/RegisterPage').then((page) => ({ default: page.RegisterPage })));
const PrivacyPage = lazy(() => import('../pages/PrivacyPage').then((page) => ({ default: page.PrivacyPage })));
const StatusPage = lazy(() => import('../pages/StatusPage').then((page) => ({ default: page.StatusPage })));
const areas = {
  customer: lazy(() => import('./CustomerArea')),
  pharmacy: lazy(() => import('./PharmacyArea')),
  rider: lazy(() => import('./RiderArea')),
  admin: lazy(() => import('./AdminArea')),
};

export function AppRoutes() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-xl p-4 pt-12">
          <Skeleton lines={4} />
        </div>
      }
    >
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route element={<AuthLayout />}>
          <Route element={<GuestRoute />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          </Route>
          <Route path="/admin-invitation" element={<InvitationPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/status" element={<StatusPage />} />
        </Route>
        {roles.map((role) => {
          const Area = areas[role];
          return (
            <Route key={role} element={<RoleRoute role={role} />}>
              <Route path={`/${role}/*`} element={<Area />} />
            </Route>
          );
        })}
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
