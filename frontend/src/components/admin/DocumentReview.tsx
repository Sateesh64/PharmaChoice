import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { toApiError } from '../../services/apiClient';
import { formatDate } from '../../utils/format';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { ErrorState } from '../common/ErrorState';
import { DocumentBadge } from '../documents/DocumentBadge';
import type { FiledDocument } from '../documents/DocumentsCard';
import { FileViewer } from '../modals/FileViewer';
import { ReasonDialog } from '../modals/ReasonDialog';

interface DocumentReviewProps<K extends string> {
  names: Record<K, string>;
  documents: FiledDocument<K>[];
  required: K[];
  /** Who reads the reason: "pharmacy" or "rider". */
  owner: 'pharmacy' | 'rider';
  review: (id: string, decision: 'approved' | 'rejected', reason?: string) => Promise<unknown>;
  refresh: () => Promise<unknown>;
}

/** An administrator looks at each document and approves or rejects it. */
export function DocumentReview<K extends string>({ names, documents, required, owner, review, refresh }: DocumentReviewProps<K>) {
  const [viewing, setViewing] = useState<FiledDocument<K>>();
  const [rejecting, setRejecting] = useState<FiledDocument<K>>();
  const approve = useMutation({ mutationFn: (id: string) => review(id, 'approved'), onSettled: refresh });
  const missing = required.filter((type) => !documents.some((document) => document.documentType === type));
  return (
    <Card title="Documents">
      {missing.length ? <p className="text-bad-ink">Not added yet: {missing.map((type) => names[type]).join(', ')}</p> : null}
      <ul className="flex flex-col divide-y divide-line">
        {documents.map((document) => {
          const name = names[document.documentType];
          return (
            <li key={document.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex flex-col items-start gap-1">
                <span className="font-semibold">{name}</span>
                <DocumentBadge document={document} />
                {document.expiresOn ? <span className="text-sm text-muted">Valid until {formatDate(document.expiresOn)}</span> : null}
                {document.rejectionReason ? <span className="text-sm text-bad-ink">{document.rejectionReason}</span> : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button look="secondary" aria-label={`View ${name}`} onClick={() => setViewing(document)}>
                  View
                </Button>
                {document.status === 'approved' ? null : (
                  <Button look="secondary" aria-label={`Approve ${name}`} disabled={approve.isPending} onClick={() => approve.mutate(document.id)}>
                    Approve
                  </Button>
                )}
                {document.status === 'rejected' ? null : (
                  <Button look="danger" aria-label={`Reject ${name}`} onClick={() => setRejecting(document)}>
                    Reject
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {approve.isError ? <ErrorState error={toApiError(approve.error)} /> : null}
      {viewing ? <FileViewer fileId={viewing.id} title={names[viewing.documentType]} onClose={() => setViewing(undefined)} /> : null}
      {rejecting ? (
        <ReasonDialog
          title={`Reject ${names[rejecting.documentType]}?`}
          label={`Reason for the ${owner}`}
          confirmLabel="Reject document"
          onConfirm={async (reason) => {
            await review(rejecting.id, 'rejected', reason);
            await refresh();
          }}
          onClose={() => setRejecting(undefined)}
        />
      ) : null}
    </Card>
  );
}
