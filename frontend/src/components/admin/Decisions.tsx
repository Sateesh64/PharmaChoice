import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { toApiError } from '../../services/apiClient';
import type { Decision } from '../../types/admin';
import type { VerificationStatus } from '../../types/pharmacy';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { ErrorState } from '../common/ErrorState';
import { ReasonDialog } from '../modals/ReasonDialog';

const possible: Record<VerificationStatus, Decision[]> = {
  draft: [],
  submitted: ['approve', 'reject'],
  approved: ['suspend'],
  rejected: [],
  suspended: ['restore', 'reject'],
};

interface DecisionsProps {
  owner: 'pharmacy' | 'rider';
  status: VerificationStatus;
  documentNames: Record<string, string>;
  /** What stops at once. */
  suspendMessage: string;
  decide: (decision: Decision, reason?: string) => Promise<unknown>;
  refresh: () => Promise<unknown>;
}

/** Approve, reject, suspend or restore a pharmacy or a rider. */
export function Decisions({ owner, status, documentNames, suspendMessage, decide, refresh }: DecisionsProps) {
  const words: Record<Decision, { button: string; title: string; message?: string }> = {
    approve: { button: `Approve ${owner}`, title: '' },
    restore: { button: `Restore ${owner}`, title: '' },
    reject: { button: 'Do not approve', title: `Do not approve this ${owner}?`, message: `The ${owner} can correct the details and send them again.` },
    suspend: { button: `Suspend ${owner}`, title: `Suspend this ${owner}?`, message: suspendMessage },
  };
  const [asking, setAsking] = useState<Decision>();
  const send = useMutation({ mutationFn: (decision: Decision) => decide(decision), onSettled: refresh });
  const options = possible[status];
  const problem = send.isError ? toApiError(send.error) : undefined;
  if (!options.length) return null;
  return (
    <Card title="Decision">
      {problem ? <ErrorState error={problem} /> : null}
      {problem?.fields.length ? <p className="text-bad-ink">Approve first: {problem.fields.map(({ field }) => documentNames[field] ?? field).join(', ')}</p> : null}
      <div className="flex flex-wrap gap-3">
        {options.map((decision) =>
          decision === 'approve' || decision === 'restore' ? (
            <Button key={decision} disabled={send.isPending} onClick={() => send.mutate(decision)}>
              {words[decision].button}
            </Button>
          ) : (
            <Button key={decision} look="danger" onClick={() => setAsking(decision)}>
              {words[decision].button}
            </Button>
          ),
        )}
      </div>
      {asking ? (
        <ReasonDialog
          title={words[asking].title}
          {...(words[asking].message ? { message: words[asking].message } : {})}
          label={`Reason for the ${owner}`}
          confirmLabel={words[asking].button}
          onConfirm={async (reason) => {
            await decide(asking, reason);
            await refresh();
          }}
          onClose={() => setAsking(undefined)}
        />
      ) : null}
    </Card>
  );
}
