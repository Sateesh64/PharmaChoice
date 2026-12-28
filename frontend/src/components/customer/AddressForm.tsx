import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useUser } from '../../context/AuthContext';
import * as customer from '../../services/customer.service';
import type { Address, ServiceArea } from '../../types/customer';
import { useSubmit } from '../../utils/forms';
import { phoneRule } from '../../utils/validation';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { QueryState } from '../common/QueryState';
import { SelectField } from '../forms/SelectField';
import { TextField } from '../forms/TextField';
import { PlacePicker, type Place } from './PlacePicker';

export const addressLabels = { home: 'Home', office: 'Office', other: 'Other' };

const schema = z.object({
  label: z.enum(['home', 'office', 'other']),
  contactName: z.string().trim().min(2, 'Enter the name of the person receiving it'),
  contactPhone: phoneRule,
  line1: z.string().trim().min(1, 'Enter the house number and street'),
  line2: z.string().trim(),
  landmark: z.string().trim(),
  city: z.string().trim().min(1, 'Enter the city'),
  district: z.string().min(1, 'Choose the district'),
  pincode: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a 6-digit PIN code'),
  place: z.custom<Place | undefined>(Boolean, 'Choose the place, so a rider can find you').transform((value) => value as Place),
  isDefault: z.boolean(),
});

interface AddressFormProps {
  address?: Address | undefined;
  onSaved: (address: Address) => void;
}

function Fields({ address, area, onSaved }: AddressFormProps & { area: ServiceArea }) {
  const user = useUser();
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      label: address?.label ?? 'home',
      contactName: address?.contactName ?? user.fullName,
      contactPhone: (address?.contactPhone ?? user.phone ?? '').replace('+91', ''),
      line1: address?.line1 ?? '',
      line2: address?.line2 ?? '',
      landmark: address?.landmark ?? '',
      city: address?.city ?? area.name,
      district: address?.district ?? '',
      pincode: address?.pincode ?? '',
      place: address ? { latitude: address.latitude, longitude: address.longitude } : undefined,
      isDefault: address?.isDefault ?? false,
    },
  });
  const { errors } = form.formState;
  const place = form.watch('place');
  const { onSubmit, error, busy } = useSubmit(form, async ({ place: point, ...values }) => {
    const details = { ...values, ...point, state: area.state };
    onSaved(address ? await customer.editAddress(address.id, details) : await customer.addAddress(details));
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <PlacePicker
        value={place}
        start={area}
        onChange={(next) => form.setValue('place', next, { shouldValidate: true, shouldDirty: true })}
        error={errors.place?.message}
      />
      <TextField label="House number and street" autoComplete="address-line1" error={errors.line1?.message} {...form.register('line1')} />
      <TextField label="Area (optional)" autoComplete="address-line2" error={errors.line2?.message} {...form.register('line2')} />
      <TextField label="Landmark (optional)" error={errors.landmark?.message} {...form.register('landmark')} />
      <div className="grid grid-cols-2 gap-3">
        <TextField label="City" autoComplete="address-level2" error={errors.city?.message} {...form.register('city')} />
        <TextField label="PIN code" inputMode="numeric" autoComplete="postal-code" error={errors.pincode?.message} {...form.register('pincode')} />
      </div>
      <SelectField label={`District in ${area.state}`} error={errors.district?.message} {...form.register('district')}>
        <option value="">Choose</option>
        {area.districts.map((district) => (
          <option key={district}>{district}</option>
        ))}
      </SelectField>
      <TextField label="Who receives it" autoComplete="name" error={errors.contactName?.message} {...form.register('contactName')} />
      <TextField label="Their mobile number" type="tel" autoComplete="tel" error={errors.contactPhone?.message} {...form.register('contactPhone')} />
      <SelectField label="Save as" {...form.register('label')}>
        {Object.entries(addressLabels).map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </SelectField>
      {address?.isDefault ? null : (
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" className="size-5" {...form.register('isDefault')} />
          Use this address first
        </label>
      )}
      {error ? <ErrorState error={error} /> : null}
      <Button type="submit" disabled={busy}>
        Save address
      </Button>
    </form>
  );
}

export function AddressForm(props: AddressFormProps) {
  const areas = useQuery({ queryKey: ['service-areas'], queryFn: ({ signal }) => customer.getServiceAreas(signal), staleTime: Infinity });
  return (
    <QueryState query={areas} label="Loading the form">
      {([area]) => (area ? <Fields {...props} area={area} /> : <p>We do not deliver anywhere yet.</p>)}
    </QueryState>
  );
}
