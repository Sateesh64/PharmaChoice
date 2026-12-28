import type { ReactNode } from 'react';
import { useState } from 'react';
import type { Prescription } from '../../types/customer';
import { formatDate } from '../../utils/format';
import { FileViewer } from '../modals/FileViewer';
import { Button } from './Button';

interface PrescriptionListProps<T extends Prescription> {
  prescriptions: T[];
  viewerTitle: string;
  children?: (prescription: T) => ReactNode;
}

export function PrescriptionList<T extends Prescription>({ prescriptions, viewerTitle, children }: PrescriptionListProps<T>) {
  const [viewing, setViewing] = useState<string>();
  return (
    <>
      {prescriptions.map((prescription) => (
        <div key={prescription.fileId} className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <span className="flex flex-col">
              <span className="font-semibold">For {prescription.patientName}</span>
              <span className="text-sm text-muted">
                {[prescription.prescriberName, prescription.issuedOn && formatDate(prescription.issuedOn)].filter(Boolean).join(', ')}
              </span>
            </span>
            <Button look="secondary" onClick={() => setViewing(prescription.fileId)}>
              View
            </Button>
          </div>
          {children?.(prescription)}
        </div>
      ))}
      {viewing ? <FileViewer fileId={viewing} title={viewerTitle} onClose={() => setViewing(undefined)} /> : null}
    </>
  );
}
