import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, refreshSession, setAccessToken, toApiError, whenSessionEnds } from '../services/apiClient';
import * as authService from '../services/auth.service';
import type { Session, User } from '../types/auth';
import { forgetDrafts } from '../utils/drafts';

type State =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'signedIn'; user: User; dashboardPath: string }
  | { status: 'failed'; error: ApiError };

interface Auth {
  state: State;
  /** Call after the person changed their own details. */
  updateUser: (user: User) => void;
  /** Call when the account no longer exists. */
  forget: () => void;
  /** Call with the session returned after a code or password. */
  accept: (session: Session) => void;
  signOut: () => Promise<void>;
  retry: () => void;
}

const AuthContext = createContext<Auth | undefined>(undefined);

/** Not a secret. It only remembers that this browser signed in, so visitors who never did are not asked for a session. */
const HINT = 'pharmachoice.signedIn';

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<State>(() => ({ status: localStorage.getItem(HINT) ? 'loading' : 'signedOut' }));

  const accept = useCallback((session: Session) => {
    setAccessToken(session.accessToken);
    localStorage.setItem(HINT, '1');
    setState({ status: 'signedIn', user: session.user, dashboardPath: session.dashboardPath });
  }, []);

  const forget = useCallback(() => {
    setAccessToken(undefined);
    localStorage.removeItem(HINT);
    forgetDrafts();
    queryClient.clear(); // the next person on this computer must not see earlier data
    setState({ status: 'signedOut' });
  }, [queryClient]);

  const restore = useCallback(() => {
    setState({ status: 'loading' });
    refreshSession().then(accept, (reason: unknown) => {
      const error = toApiError(reason);
      if (error.code === 'SESSION_REVOKED') forget();
      else setState({ status: 'failed', error }); // a lost connection is not a sign-out
    });
  }, [accept, forget]);

  useEffect(() => {
    whenSessionEnds(forget);
    if (localStorage.getItem(HINT)) restore();
    // Signing out in one tab signs out the others.
    const onStorage = (event: StorageEvent) => {
      if (event.key === HINT && event.newValue === null) forget();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [forget, restore]);

  const signOut = useCallback(async () => {
    await authService.logout(); // if this fails the session is still open, so the person is told
    forget();
  }, [forget]);

  const updateUser = useCallback((user: User) => {
    setState((current) => (current.status === 'signedIn' ? { ...current, user } : current));
  }, []);

  const value = useMemo(
    () => ({ state, accept, updateUser, forget, signOut, retry: restore }),
    [state, accept, updateUser, forget, signOut, restore],
  );
  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth needs AuthProvider');
  return auth;
}

/** For screens that are shown only after sign-in. */
export function useUser(): User {
  const { state } = useAuth();
  if (state.status !== 'signedIn') throw new Error('useUser needs a signed-in user');
  return state.user;
}
