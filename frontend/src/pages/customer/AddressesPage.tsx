import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AddressForm, addressLabels } from '../../components/customer/AddressForm';
import { ConfirmDialog } from '../../components/modals/ConfirmDialog';
import { Dialog } from '../../components/modals/Dialog';
import { useToast } from '../../components/notifications/Toasts';
import { getAddresses, removeAddress } from '../../services/customer.service';
import type { Address } from '../../types/customer';
import { formatPhone, oneLineAddress } from '../../utils/format';

export function AddressesPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<Address | 'new'>();
  const [removing, setRemoving] = useState<Address>();
  const addresses = useQuery({ queryKey: ['addresses'], queryFn: ({ signal }) => getAddresses(signal) });
  const reload = () => queryClient.invalidateQueries({ queryKey: ['addresses'] });
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Delivery addresses</h1>
        <Button onClick={() => setEditing('new')}>Add an address</Button>
      </div>
      <QueryState query={addresses} label="Loading your addresses">
        {(list) =>
          list.length ? (
            list.map((address) => (
              <Card key={address.id}>
                <div className="flex items-center gap-2">
                  <h2 className="section-title">{addressLabels[address.label]}</h2>
                  {address.isDefault ? <StatusBadge tone="good">Used first</StatusBadge> : null}
                </div>
                <p>{oneLineAddress(address)}</p>
                <p className="text-sm text-muted">
                  {address.contactName}, {formatPhone(address.contactPhone)}
                </p>
                <div className="flex gap-2">
                  <Button look="secondary" onClick={() => setEditing(address)}>
                    Edit
                  </Button>
                  <Button look="danger" onClick={() => setRemoving(address)}>
                    Remove
                  </Button>
                </div>
              </Card>
            ))
          ) : (
            <p className="text-muted">You have no saved address. Add one, so a pharmacy near you can be found.</p>
          )
        }
      </QueryState>
      {editing ? (
        <Dialog title={editing === 'new' ? 'Add an address' : 'Edit the address'} onClose={() => setEditing(undefined)}>
          <AddressForm
            address={editing === 'new' ? undefined : editing}
            onSaved={() => {
              setEditing(undefined);
              toast('Address saved');
              void reload();
            }}
          />
        </Dialog>
      ) : null}
      {removing ? (
        <ConfirmDialog
          title="Remove this address?"
          message="Orders already sent to it do not change."
          confirmLabel="Remove address"
          onConfirm={async () => {
            await removeAddress(removing.id);
            toast('Address removed');
            await reload();
          }}
          onClose={() => setRemoving(undefined)}
        />
      ) : null}
    </>
  );
}
