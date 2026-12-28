import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { ShowcaseBar } from './components/common/ShowcaseBar';
import { ToastProvider } from './components/notifications/Toasts';
import { AuthProvider } from './context/AuthContext';
import { LiveProvider } from './context/LiveContext';
import { AppRoutes } from './routes/AppRoutes';

export function App() {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 10_000, retry: 1 } } }));
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <BrowserRouter>
            <ShowcaseBar />
            <ToastProvider>
              <LiveProvider>
                <AppRoutes />
              </LiveProvider>
            </ToastProvider>
          </BrowserRouter>
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
