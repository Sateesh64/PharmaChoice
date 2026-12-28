import { useMutation } from '@tanstack/react-query';
import { toApiError } from '../../services/apiClient';
import { findPlace } from '../../services/position';
import { scanPharmacy } from '../../services/rider.service';
import type { Delivery } from '../../types/rider';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { Skeleton } from '../common/Skeleton';
import { Dialog } from '../modals/Dialog';
import { QrScanner } from './QrScanner';

export function ScanDialog({ delivery, onDone, onClose }: { delivery: Delivery; onDone: (delivery: Delivery) => void; onClose: () => void }) {
  const check = useMutation({
    mutationFn: async (text: string) => scanPharmacy(delivery.id, text, await findPlace()),
    onSuccess: (changed) => {
      onDone(changed);
      onClose();
    },
  });
  return (
    <Dialog title={`Code of ${delivery.pharmacy.name}`} onClose={onClose}>
      {check.isIdle ? <QrScanner onRead={check.mutate} /> : null}
      {check.isPending ? <Skeleton lines={2} label="Checking the code" /> : null}
      {check.isError ? (
        <>
          <ErrorState error={toApiError(check.error)} />
          <Button onClick={() => check.reset()}>Scan again</Button>
        </>
      ) : null}
    </Dialog>
  );
}
