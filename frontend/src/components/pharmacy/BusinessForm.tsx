import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useUser } from '../../context/AuthContext';
import { getServiceAreas } from '../../services/customer.service';
import { saveProfile } from '../../services/pharmacy.service';
import type { ServiceArea } from '../../types/customer';
import type { Business, OpeningHours } from '../../types/pharmacy';
import { useSubmit } from '../../utils/forms';
import { emailRule, phoneRule } from '../../utils/validation';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { Notice } from '../common/Notice';
import { QueryState } from '../common/QueryState';
import { PlacePicker, type Place } from '../customer/PlacePicker';
import { SelectField } from '../forms/SelectField';
import { TextField } from '../forms/TextField';
import { OpeningHoursFields } from './OpeningHoursFields';

const needed = (message: string) => z.string().trim().min(1, message);
const schema = z
  .object({
    name: needed('Enter the name of the pharmacy'),
    ownerName: z.string().trim().min(2, "Enter the owner's name"),
    contactPhone: phoneRule,
    contactEmail: emailRule,
    gstin: z.string().trim(),
    licenceNumber20: z.string().trim(),
    licenceNumber21: z.string().trim(),
    licenceExpiresOn: needed('Enter the date the licence ends'),
    pharmacistName: z.string().trim().min(2, "Enter the pharmacist's name"),
    pharmacistRegistration: needed("Enter the pharmacist's registration number"),
    line1: needed('Enter the building and street'),
    line2: z.string().trim(),
    city: needed('Enter the city'),
    district: needed('Choose the district'),
    pincode: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a 6-digit PIN code'),
    place: z.custom<Place | undefined>(Boolean, 'Choose the place of your shop').transform((value) => value as Place),
    openingHours: z.custom<OpeningHours>((value) => Object.values(value as OpeningHours).some((periods) => periods.length), 'Open on at least one day'),
  })
  .refine((value) => value.licenceNumber20 || value.licenceNumber21, {
    path: ['licenceNumber20'],
    message: 'Enter at least one licence number, Form 20 or Form 21',
  });

interface BusinessFormProps {
  business: Business | null;
  onSaved: (business: Business) => void;
}

function Fields({ business, area, onSaved }: BusinessFormProps & { area: ServiceArea }) {
  const user = useUser();
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      name: business?.name ?? '',
      ownerName: business?.ownerName ?? user.fullName,
      contactPhone: (business?.contactPhone ?? user.phone ?? '').replace('+91', ''),
      contactEmail: business?.contactEmail ?? user.email ?? '',
      gstin: business?.gstin ?? '',
      licenceNumber20: business?.licenceNumber20 ?? '',
      licenceNumber21: business?.licenceNumber21 ?? '',
      licenceExpiresOn: business?.licenceExpiresOn ?? '',
      pharmacistName: business?.pharmacistName ?? '',
      pharmacistRegistration: business?.pharmacistRegistration ?? '',
      line1: business?.line1 ?? '',
      line2: business?.line2 ?? '',
      city: business?.city ?? area.name,
      district: business?.district ?? '',
      pincode: business?.pincode ?? '',
      place: business ? { latitude: business.latitude, longitude: business.longitude } : undefined,
      openingHours: business?.openingHours ?? {},
    },
  });
  const { errors } = form.formState;
  const { onSubmit, error, busy } = useSubmit(form, async ({ place, ...values }) => {
    onSaved(await saveProfile({ ...values, ...place, state: area.state }));
  });
  const isChecked = business?.verificationStatus === 'submitted' || business?.verificationStatus === 'approved';

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-2xl flex-col gap-4">
      {isChecked ? (
        <Notice tone="wait">
          You can change your phone, email and opening hours at any time. If you change anything else, you stop taking new requests until an administrator has
          approved you again.
        </Notice>
      ) : null}
      <TextField label="Pharmacy name" error={errors.name?.message} {...form.register('name')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Owner's name" error={errors.ownerName?.message} {...form.register('ownerName')} />
        <TextField label="GSTIN (optional)" error={errors.gstin?.message} {...form.register('gstin')} />
        <TextField label="Shop phone" type="tel" error={errors.contactPhone?.message} {...form.register('contactPhone')} />
        <TextField label="Shop email" type="email" error={errors.contactEmail?.message} {...form.register('contactEmail')} />
        <TextField label="Drug licence number, Form 20" error={errors.licenceNumber20?.message} {...form.register('licenceNumber20')} />
        <TextField label="Drug licence number, Form 21" error={errors.licenceNumber21?.message} {...form.register('licenceNumber21')} />
        <TextField label="Licence ends on" type="date" error={errors.licenceExpiresOn?.message} {...form.register('licenceExpiresOn')} />
        <span className="hidden sm:block" />
        <TextField label="Registered pharmacist" error={errors.pharmacistName?.message} {...form.register('pharmacistName')} />
        <TextField label="Pharmacist's registration number" error={errors.pharmacistRegistration?.message} {...form.register('pharmacistRegistration')} />
      </div>
      <TextField label="Building and street" autoComplete="address-line1" error={errors.line1?.message} {...form.register('line1')} />
      <TextField label="Area (optional)" autoComplete="address-line2" error={errors.line2?.message} {...form.register('line2')} />
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="City" error={errors.city?.message} {...form.register('city')} />
        <SelectField label={`District in ${area.state}`} error={errors.district?.message} {...form.register('district')}>
          <option value="">Choose</option>
          {area.districts.map((district) => (
            <option key={district}>{district}</option>
          ))}
        </SelectField>
        <TextField label="PIN code" inputMode="numeric" error={errors.pincode?.message} {...form.register('pincode')} />
      </div>
      <PlacePicker
        value={form.watch('place')}
        start={area}
        onChange={(place) => form.setValue('place', place, { shouldValidate: true })}
        error={errors.place?.message}
      />
      <OpeningHoursFields
        value={form.watch('openingHours')}
        onChange={(hours) => form.setValue('openingHours', hours, { shouldValidate: form.formState.isSubmitted })}
        error={errors.openingHours?.message as string | undefined}
      />
      {error ? <ErrorState error={error} /> : null}
      <Button type="submit" className="self-start" disabled={busy}>
        {busy ? 'Saving' : 'Save details'}
      </Button>
    </form>
  );
}

export function BusinessForm(props: BusinessFormProps) {
  const areas = useQuery({ queryKey: ['service-areas'], queryFn: ({ signal }) => getServiceAreas(signal), staleTime: Infinity });
  return (
    <QueryState query={areas} label="Loading the form">
      {([area]) => (area ? <Fields {...props} area={area} /> : <p>No area is open for pharmacies yet.</p>)}
    </QueryState>
  );
}
