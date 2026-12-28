import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { setUserStatus } from '../../services/management.service';
import type { User } from '../../types/auth';
import { Button } from '../common/Button';
import { StatusBadge } from '../common/StatusBadge';
import { ReasonDialog } from '../modals/ReasonDialog';
import { useToast } from '../notifications/Toasts';

const words: Record<string, { label: string; tone: 'good' | 'wait' | 'bad' }> = {
  pending: { label: 'Not confirmed yet', tone: 'wait' },
  active: { label: 'Active', tone: 'good' },
  suspended: { label: 'Suspended', tone: 'bad' },
  deleted: { label: 'Closed', tone: 'bad' },
};
export const accountStatuses = Object.entries(words).map(([value, { label }]) => ({ value, label }));
export const AccountBadge = ({ status }: { status: string }) => <StatusBadge tone={words[status]?.tone ?? 'wait'}>{words[status]?.label ?? status}</StatusBadge>;

export function SuspendButton({ user }: { user: User }) {
  const [isOpen, setIsOpen] = useState(false);
  const queryClient = useQueryClient();
  const toast = useToast();
  if (user.status !== 'active' && user.status !== 'suspended') return null;
  const isActive = user.status === 'active';
  const verb = isActive ? 'Suspend' : 'Reactivate';
  return (
    <>
      <Button look={isActive ? 'danger' : 'secondary'} aria-label={`${verb} ${user.fullName}`} onClick={() => setIsOpen(true)}>
        {verb}
      </Button>
      {isOpen ? (
        <ReasonDialog
          title={`${verb} ${user.fullName}?`}
          message={
            isActive
              ? 'They are signed out everywhere at once and cannot sign in. Orders that are under way go on. They get a text message without the reason.'
              : 'They can sign in again and get a text message.'
          }
          label="Reason, for the log"
          confirmLabel={verb}
          onConfirm={async (reason) => {
            await setUserStatus(user.id, isActive ? 'suspended' : 'active', reason);
            await queryClient.invalidateQueries({ queryKey: ['admin'] });
            toast(isActive ? 'The account is suspended' : 'The account is active again');
          }}
          onClose={() => setIsOpen(false)}
        />
      ) : null}
    </>
  );
}
