import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Icon } from './Icon';

export function SignOutButton() {
  const { signOut } = useAuth();
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  const leave = () => {
    setState('busy');
    signOut().catch(() => setState('failed'));
  };
  return (
    <button
      type="button"
      disabled={state === 'busy'}
      onClick={leave}
      className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 max-[22.5rem]:px-1 text-left font-semibold whitespace-nowrap text-white hover:bg-white/10"
    >
      <Icon name="signOut" className="size-5 max-[22.5rem]:hidden" />
      {state === 'failed' ? 'Could not sign out. Try again' : 'Sign out'}
    </button>
  );
}
