import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toApiError, type ApiError } from '../../services/apiClient';
import type { FilePurpose } from '../../services/customer.service';
import type { BusinessDocument } from '../../types/pharmacy';
import { formatDate } from '../../utils/format';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { ErrorState } from '../common/ErrorState';
import { QueryState } from '../common/QueryState';
import { FileButton } from '../forms/FileButton';
import { TextField } from '../forms/TextField';
import { Dialog } from '../modals/Dialog';
import { FileViewer } from '../modals/FileViewer';
import { DocumentBadge } from './DocumentBadge';

export type FiledDocument<K extends string> = Omit<BusinessDocument, 'documentType'> & { documentType: K };

interface DocumentsCardProps<K extends string> {
  names: Record<K, string>;
  required: K[];
  purpose: FilePurpose;
  load: (signal: AbortSignal) => Promise<FiledDocument<K>[]>;
  add: (document: { documentType: K; fileId: string; expiresOn?: string }) => Promise<unknown>;
  /** The profile, whose status changes with a new document. */
  profileKey: string[];
  canChange: boolean;
  /** Shown before a document of somebody who is already approved is replaced. */
  replaceWarning?: string | undefined;
}

type UploadProps<K extends string> = Pick<DocumentsCardProps<K>, 'names' | 'purpose' | 'add' | 'profileKey' | 'replaceWarning'> & { type: K; onClose: () => void };

function UploadDialog<K extends string>({ type, names, purpose, add, profileKey, replaceWarning, onClose }: UploadProps<K>) {
  const queryClient = useQueryClient();
  const [expiresOn, setExpiresOn] = useState('');
  const [error, setError] = useState<ApiError>();
  const save = async (fileId: string) => {
    try {
      await add({ documentType: type, fileId, ...(expiresOn ? { expiresOn } : {}) });
      await Promise.all([queryClient.invalidateQueries({ queryKey: profileKey }), queryClient.invalidateQueries({ queryKey: ['documents'] })]);
      onClose();
    } catch (reason) {
      setError(toApiError(reason));
    }
  };
  return (
    <Dialog title={names[type]} onClose={onClose}>
      {replaceWarning ? <p>{replaceWarning}</p> : null}
      <TextField label="Valid until (if printed on it)" type="date" value={expiresOn} onChange={(event) => setExpiresOn(event.target.value)} />
      <FileButton label="Choose the file" purpose={purpose} onUploaded={(file) => void save(file.id)} />
      {error ? <ErrorState error={error} /> : null}
    </Dialog>
  );
}

/** For pharmacies and riders: what is needed, what was added, and what an administrator said about it. */
export function DocumentsCard<K extends string>({ load, required, canChange, ...rest }: DocumentsCardProps<K>) {
  const { names } = rest;
  const documents = useQuery({ queryKey: ['documents'], queryFn: ({ signal }) => load(signal) });
  const [adding, setAdding] = useState<K>();
  const [viewing, setViewing] = useState<FiledDocument<K>>();
  const optional = (Object.keys(names) as K[]).filter((type) => !required.includes(type));
  return (
    <Card title="Documents">
      <p className="text-sm text-muted">Only you and an administrator can open these files.</p>
      <QueryState query={documents} label="Loading your documents">
        {(list) => (
          <ul className="flex flex-col divide-y divide-line">
            {[...required, ...optional].map((type) => {
              const document = list.find((entry) => entry.documentType === type);
              const isNeeded = required.includes(type);
              return (
                <li key={type} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="flex min-w-0 flex-col items-start gap-1">
                    <span className="font-semibold">
                      {names[type]}
                      {isNeeded ? '' : ' (optional)'}
                    </span>
                    {document ? <DocumentBadge document={document} /> : <span className="text-sm text-muted">{isNeeded ? 'Needed' : 'Not added'}</span>}
                    {document?.expiresOn ? <span className="text-sm text-muted">Valid until {formatDate(document.expiresOn)}</span> : null}
                    {document?.rejectionReason ? <span className="text-sm text-bad-ink">{document.rejectionReason}</span> : null}
                  </div>
                  <div className="flex gap-2">
                    {document ? (
                      <Button look="secondary" aria-label={`View ${names[type]}`} onClick={() => setViewing(document)}>
                        View
                      </Button>
                    ) : null}
                    {canChange ? (
                      <Button look="secondary" aria-label={`${document ? 'Replace' : 'Add'} ${names[type]}`} onClick={() => setAdding(type)}>
                        {document ? 'Replace' : 'Add'}
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </QueryState>
      {adding ? <UploadDialog {...rest} type={adding} onClose={() => setAdding(undefined)} /> : null}
      {viewing ? <FileViewer fileId={viewing.id} title={names[viewing.documentType]} onClose={() => setViewing(undefined)} /> : null}
    </Card>
  );
}
