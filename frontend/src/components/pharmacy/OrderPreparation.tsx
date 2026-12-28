import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useFieldArray, useForm, type Control, type UseFormRegister } from 'react-hook-form';
import { toApiError } from '../../services/apiClient';
import * as finance from '../../services/finance.service';
import type { PaidOrder } from '../../types/finance';
import type { InboxDetails } from '../../types/pharmacy';
import { formatDateTime, formatMoney } from '../../utils/format';
import { useSubmit } from '../../utils/forms';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { ErrorState } from '../common/ErrorState';
import { Notice } from '../common/Notice';
import { TextField } from '../forms/TextField';
import { TestMark } from '../finance/parts';
import { FileViewer } from '../modals/FileViewer';
import { ReasonDialog } from '../modals/ReasonDialog';

interface BatchRow {
  batchNumber: string;
  expiresOn: string;
  quantity: string;
}
interface BillForm {
  lines: { batches: BatchRow[] }[];
}
const emptyRow = { batchNumber: '', expiresOn: '', quantity: '' };

function LineBatches({ line, index, control, register }: { line: PaidOrder['lines'][number]; index: number; control: Control<BillForm>; register: UseFormRegister<BillForm> }) {
  const { fields, append, remove } = useFieldArray({ control, name: `lines.${index}.batches` });
  const name = [line.medicineName, line.strength].filter(Boolean).join(' ');
  return (
    <fieldset className="flex flex-col gap-3 border-t border-line pt-3">
      <legend className="float-left mb-3 w-full font-semibold">
        {name}: {line.quantity} × {line.unit}
      </legend>
      {fields.map((field, row) => (
        <div key={field.id} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_6rem_auto]">
          <TextField label="Batch number" required maxLength={40} {...register(`lines.${index}.batches.${row}.batchNumber`)} />
          <TextField label="Expiry date" required type="date" {...register(`lines.${index}.batches.${row}.expiresOn`)} />
          <TextField label="Quantity" required type="number" min={1} max={line.quantity} {...register(`lines.${index}.batches.${row}.quantity`)} />
          {fields.length > 1 ? (
            <Button look="secondary" aria-label={`Remove batch ${row + 1} of ${name}`} onClick={() => remove(row)}>
              Remove
            </Button>
          ) : null}
        </div>
      ))}
      <Button look="secondary" className="self-start" aria-label={`Add another batch of ${name}`} onClick={() => append(emptyRow)}>
        Add another batch
      </Button>
    </fieldset>
  );
}

/** The batches that are really packed. The API checks that they match what was paid for and have not expired. */
function BillFields({ requestId, order, refresh }: { requestId: string; order: PaidOrder; refresh: () => Promise<unknown> }) {
  const form = useForm<BillForm>({
    defaultValues: {
      lines: order.lines.map(({ batches }) => ({
        batches: batches.length ? batches.map((batch) => ({ ...batch, quantity: String(batch.quantity) })) : [emptyRow],
      })),
    },
  });
  const { onSubmit, error, busy } = useSubmit(form, async ({ lines }) => {
    const rows = lines.flatMap(({ batches }, index) =>
      batches.map((batch) => ({ ...batch, quantity: Number(batch.quantity), quotationItemId: order.lines[index]!.id })),
    );
    await finance.createBill(requestId, rows);
    await refresh();
  });
  return (
    // The browser itself checks that every field is filled in.
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <p>Check the batch number and expiry date on each pack. They are printed on the bill, which cannot be changed later.</p>
      {order.lines.map((line, index) => (
        <LineBatches key={line.id} line={line} index={index} control={form.control} register={form.register} />
      ))}
      {error ? (
        <>
          <ErrorState error={error} />
          {error.fields.length > 1 ? (
            <ul className="list-disc pl-5 text-bad-ink">
              {error.fields.map(({ message }) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
      <Button type="submit" className="self-start" disabled={busy}>
        Make the bill
      </Button>
    </form>
  );
}

export function OrderPreparation({ request, order, refresh }: { request: InboxDetails; order: PaidOrder; refresh: () => Promise<unknown> }) {
  const [open, setOpen] = useState<'bill' | 'stop'>();
  const next = useMutation({
    mutationFn: (step: 'prepare' | 'ready') => (step === 'prepare' ? finance.startPreparing(request.id) : finance.markReady(request.id)),
    onSettled: refresh,
  });
  const { bill, preparationStatus } = order;
  return (
    <Card title="Prepare this order">
      <p className="text-sm text-muted">Paid {formatDateTime(order.paidAt)}</p>
      <TestMark isTest={order.isTest} />
      {preparationStatus === 'not_started' ? (
        <>
          <p>The customer has paid. Start when you begin to pack.</p>
          <Button className="self-start" disabled={next.isPending} onClick={() => next.mutate('prepare')}>
            Start preparing
          </Button>
        </>
      ) : null}
      {preparationStatus === 'preparing' && !bill ? <BillFields requestId={request.id} order={order} refresh={refresh} /> : null}
      {bill ? (
        <div className="flex flex-wrap items-center gap-3">
          <span>
            Bill {bill.billNumber}, {formatMoney(bill.netTotal)}
          </span>
          <Button look="secondary" onClick={() => setOpen('bill')}>
            See the bill
          </Button>
        </div>
      ) : null}
      {preparationStatus === 'preparing' && bill ? (
        <Button className="self-start" disabled={next.isPending} onClick={() => next.mutate('ready')}>
          Packed and ready
        </Button>
      ) : null}
      {preparationStatus === 'ready' && request.status === 'paid' ? (
        <Notice tone="good">Packed and ready. We are looking for a rider. Keep the package until one scans your code.</Notice>
      ) : null}
      {next.isError ? <ErrorState error={toApiError(next.error)} /> : null}
      {request.status === 'paid' ? (
        <Button look="danger" className="self-start" onClick={() => setOpen('stop')}>
          I cannot supply this order
        </Button>
      ) : null}
      {open === 'bill' && bill ? (
        <FileViewer fileId={`bill-${request.id}`} title={`Bill ${bill.billNumber}`} getLink={() => finance.getPharmacyBill(request.id)} onClose={() => setOpen(undefined)} />
      ) : null}
      {open === 'stop' ? (
        <ReasonDialog
          title="Cancel this paid order?"
          message="The customer gets all of the money back, and you are not paid for this order. This cannot be undone."
          label="Reason for the customer"
          confirmLabel="Cancel and refund"
          onConfirm={async (reason) => {
            await finance.cannotSupply(request.id, reason);
            await refresh();
          }}
          onClose={() => setOpen(undefined)}
        />
      ) : null}
    </Card>
  );
}
