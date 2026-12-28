import { useMutation } from '@tanstack/react-query';
import { toApiError } from '../../services/apiClient';
import { startPayment } from '../../services/finance.service';
import { openPaymentPage } from '../../services/paymentPage';
import { formatMoney } from '../../utils/format';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';

/** Opens the payment page. The API decides the amount, so the one shown here is only for reading. */
export function PayButton({ requestId, amount, onRefused }: { requestId: string; amount: string; onRefused: () => unknown }) {
  const pay = useMutation({
    mutationFn: async () => openPaymentPage(await startPayment(requestId)),
    onError: onRefused, // it may be paid already, or too late
  });
  return (
    <div className="flex flex-col items-start gap-3">
      {pay.isError ? <ErrorState error={toApiError(pay.error)} /> : null}
      {/* It stays off after success, because the browser is then leaving this page. */}
      <Button disabled={pay.isPending || pay.isSuccess} onClick={() => pay.mutate()}>
        {pay.isPending || pay.isSuccess ? 'Opening the payment page' : `Pay ${formatMoney(amount)}`}
      </Button>
    </div>
  );
}
