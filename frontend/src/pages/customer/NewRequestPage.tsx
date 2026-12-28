import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, buttonLook } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { EmptyState } from '../../components/common/EmptyState';
import { ErrorState } from '../../components/common/ErrorState';
import { Notice } from '../../components/common/Notice';
import { QueryState } from '../../components/common/QueryState';
import { AddressForm, addressLabels } from '../../components/customer/AddressForm';
import { RuleBadge } from '../../components/customer/medicineParts';
import { PharmacyPicker } from '../../components/customer/PharmacyPicker';
import { PrescriptionDialog, toPrescription } from '../../components/customer/PrescriptionDialog';
import { TextArea } from '../../components/forms/TextArea';
import { Dialog } from '../../components/modals/Dialog';
import { useRequestDraft, type DraftItem } from '../../context/RequestDraftContext';
import { toApiError } from '../../services/apiClient';
import { getAddresses, sendRequest } from '../../services/customer.service';
import type { NewRequest } from '../../types/customer';
import { oneLineAddress } from '../../utils/format';

const MAX_QUANTITY = 100;

function ItemRow({ item }: { item: DraftItem }) {
  const { changeItem, removeItem } = useRequestDraft();
  const name = `${item.medicineName} ${item.strength ?? ''}`.trim();
  const step = (by: number) => changeItem(item.key, { quantity: Math.min(MAX_QUANTITY, Math.max(1, item.quantity + by)) });
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col items-start gap-1">
          <span className="font-semibold">{name}</span>
          <span className="text-sm text-muted">{item.unit}</span>
          {item.photoName ? <span className="text-sm text-muted">Photo: {item.photoName}</span> : null}
          <RuleBadge rule={item.prescriptionRule} />
        </div>
        <button type="button" aria-label={`Remove ${name}`} onClick={() => removeItem(item.key)} className="min-h-11 cursor-pointer text-link">
          Remove
        </button>
      </div>
      <div className="flex items-center gap-3">
        <Button look="secondary" aria-label={`One less ${name}`} disabled={item.quantity <= 1} onClick={() => step(-1)}>
          −
        </Button>
        <span aria-live="polite" className="min-w-8 text-center font-semibold">
          {item.quantity}
        </span>
        <Button look="secondary" aria-label={`One more ${name}`} disabled={item.quantity >= MAX_QUANTITY} onClick={() => step(1)}>
          +
        </Button>
      </div>
    </li>
  );
}

const modes = [
  { value: 'nearby', title: 'Nearby pharmacies', text: 'The first to accept prepares your quotation.' },
  { value: 'selected', title: 'A pharmacy I choose', text: 'Only that pharmacy sees the request.' },
] as const;

export function NewRequestPage() {
  const { draft, update, clear } = useRequestDraft();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<'address' | 'newAddress' | 'prescription' | 'pharmacy'>();
  const close = () => setOpen(undefined);

  const addresses = useQuery({ queryKey: ['addresses'], queryFn: ({ signal }) => getAddresses(signal) });
  const address = addresses.data?.find(({ id }) => id === draft.addressId) ?? addresses.data?.[0];
  const needing = draft.items.filter((item) => item.prescriptionRule === 'required');
  const medicineIds = draft.items.flatMap((item) => item.medicineId ?? []);

  const send = useMutation({
    mutationFn: (request: NewRequest) => sendRequest(draft.key, request),
    onSuccess: async (request) => {
      queryClient.setQueryData(['request', request.id], request);
      void queryClient.invalidateQueries({ queryKey: ['requests'] });
      await navigate(`/customer/requests/${request.id}`, { replace: true });
      clear();
    },
  });

  /** What still has to be done, in the order of the page. */
  const missing = !address
    ? 'Add a delivery address'
    : needing.length && !draft.prescriptions.length
      ? `Add a prescription for ${needing.map((item) => item.medicineName).join(', ')}`
      : draft.mode === 'selected' && !draft.pharmacy
        ? 'Choose a pharmacy'
        : undefined;

  const submit = () => {
    if (!address || missing) return;
    send.mutate({
      ...(draft.mode === 'selected' && draft.pharmacy ? { selectionMode: 'selected', pharmacyId: draft.pharmacy.id } : { selectionMode: 'nearby' }),
      addressId: address.id,
      items: draft.items.map(({ key: _key, prescriptionRule: _rule, photoName: _photo, ...item }) => ({
        ...item,
        allowSubstitute: draft.allowSubstitutes,
      })),
      prescriptions: draft.prescriptions.map(toPrescription),
      instructions: draft.instructions,
    });
  };

  if (!draft.items.length) {
    return (
      <>
        <h1 className="page-title">Request medicines</h1>
        <EmptyState>Your list is empty.</EmptyState>
        <Link to="/customer/medicines" className={`${buttonLook()} self-center`}>
          Find medicines
        </Link>
      </>
    );
  }

  return (
    <>
      <h1 className="page-title">Request medicines</h1>

      <div data-wide className="grid gap-4 lg:grid-cols-[3fr_2fr] lg:items-start lg:gap-5">
        <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
          <Card title="1. Medicines">
            <ul className="flex flex-col divide-y divide-line">
              {draft.items.map((item) => (
                <ItemRow key={item.key} item={item} />
              ))}
            </ul>
            <Link to="/customer/medicines" className="flex min-h-11 items-center self-start text-link">
              Add a medicine
            </Link>
            <label className="flex min-h-11 items-start gap-3">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0" checked={draft.allowSubstitutes} onChange={(event) => update({ allowSubstitutes: event.target.checked })} />
              The pharmacy may suggest a substitute. I will approve each one.
            </label>
            <TextArea
              label="Instructions for the pharmacy (optional)"
              maxLength={1000}
              value={draft.instructions}
              onChange={(event) => update({ instructions: event.target.value })}
            />
          </Card>

          <Card title="2. Prescription">
            {needing.length ? (
              <p>Needed for {needing.map((item) => item.medicineName).join(', ')}.</p>
            ) : (
              <p className="text-muted">Not needed for the medicines in your list that we know.</p>
            )}
            {draft.prescriptions.map((prescription) => (
              <div key={prescription.fileId} className="flex items-center justify-between gap-3">
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold break-all">{prescription.fileName}</span>
                  <span className="text-sm text-muted">For {prescription.patientName}</span>
                </span>
                <Button look="secondary" onClick={() => update({ prescriptions: draft.prescriptions.filter(({ fileId }) => fileId !== prescription.fileId) })}>
                  Remove
                </Button>
              </div>
            ))}
            <Button look="secondary" onClick={() => setOpen('prescription')}>
              Add a prescription
            </Button>
          </Card>
        </div>
        <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
          <Card title="3. Deliver to">
            <QueryState query={addresses} label="Loading your addresses">
              {() =>
                address ? (
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex flex-col">
                      <span className="font-semibold">{addressLabels[address.label]}</span>
                      <span className="text-sm text-muted">{oneLineAddress(address)}</span>
                    </span>
                    <Button look="secondary" onClick={() => setOpen('address')}>
                      Change
                    </Button>
                  </div>
                ) : (
                  <Button look="secondary" onClick={() => setOpen('newAddress')}>
                    Add an address
                  </Button>
                )
              }
            </QueryState>
          </Card>

          <Card title="4. Who should supply it?">
            <fieldset className="flex flex-col gap-2.5">
              <legend className="pb-2.5 text-sm text-muted">Your name and prescription stay hidden until a pharmacy accepts.</legend>
              {modes.map((mode) => (
                <label key={mode.value} className="flex items-start gap-3 p-3 choice">
                  <input type="radio" name="mode" className="mt-0.5 size-5 shrink-0" checked={draft.mode === mode.value} onChange={() => update({ mode: mode.value })} />
                  <span className="flex flex-col">
                    <span className="font-semibold">{mode.title}</span>
                    <span className="text-sm text-muted">{mode.text}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {draft.mode === 'selected' && address ? (
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold">{draft.pharmacy?.name ?? 'No pharmacy chosen yet'}</span>
                <Button look="secondary" onClick={() => setOpen('pharmacy')}>
                  {draft.pharmacy ? 'Change' : 'Choose'}
                </Button>
              </div>
            ) : null}
          </Card>

          {send.isError ? <ErrorState error={toApiError(send.error)} /> : null}
          {missing && addresses.isSuccess ? <Notice tone="wait">{missing} to continue.</Notice> : null}
          <Button disabled={Boolean(missing) || send.isPending} onClick={submit}>
            {send.isPending ? 'Sending' : 'Send request'}
          </Button>
          <p className="text-center text-sm text-muted">You pay nothing until you approve a price.</p>
        </div>
      </div>

      {open === 'prescription' ? <PrescriptionDialog onAdd={(added) => update({ prescriptions: [...draft.prescriptions, added] })} onClose={close} /> : null}
      {open === 'pharmacy' && address ? (
        <Dialog title="Choose a pharmacy" onClose={close}>
          <PharmacyPicker
            addressId={address.id}
            medicineIds={medicineIds}
            onChosen={({ id, name }) => {
              update({ pharmacy: { id, name } });
              close();
            }}
          />
        </Dialog>
      ) : null}
      {open === 'address' ? (
        <Dialog title="Deliver to" onClose={close}>
          <ul className="flex flex-col divide-y divide-line">
            {addresses.data?.map((option) => (
              <li key={option.id} className="flex items-center justify-between gap-3 py-3">
                <span className="flex flex-col">
                  <span className="font-semibold">{addressLabels[option.label]}</span>
                  <span className="text-sm text-muted">{oneLineAddress(option)}</span>
                </span>
                <Button
                  look="secondary"
                  onClick={() => {
                    // A pharmacy chosen for one address may not serve another.
                    update({ addressId: option.id, ...(option.id === address?.id ? {} : { pharmacy: null }) });
                    close();
                  }}
                >
                  Choose
                </Button>
              </li>
            ))}
          </ul>
          <Button look="secondary" onClick={() => setOpen('newAddress')}>
            Add another address
          </Button>
        </Dialog>
      ) : null}
      {open === 'newAddress' ? (
        <Dialog title="Add an address" onClose={close}>
          <AddressForm
            onSaved={(saved) => {
              update({ addressId: saved.id, pharmacy: null });
              void queryClient.invalidateQueries({ queryKey: ['addresses'] });
              close();
            }}
          />
        </Dialog>
      ) : null}
    </>
  );
}
