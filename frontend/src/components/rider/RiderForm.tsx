import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { getServiceAreas } from '../../services/customer.service';
import { saveRiderProfile } from '../../services/rider.service';
import type { ServiceArea } from '../../types/customer';
import { vehicleNames, type Rider, type VehicleType } from '../../types/rider';
import { todayInIndia } from '../../utils/format';
import { useSubmit } from '../../utils/forms';
import { Button } from '../common/Button';
import { ErrorState } from '../common/ErrorState';
import { Notice } from '../common/Notice';
import { QueryState } from '../common/QueryState';
import { SelectField } from '../forms/SelectField';
import { TextArea } from '../forms/TextArea';
import { TextField } from '../forms/TextField';

const needsPlate = (type: string) => type === 'motorcycle' || type === 'scooter';
const schema = z
  .object({
    areaName: z.string().min(1, 'Choose the area where you will deliver'),
    address: z.string().trim().min(1, 'Enter your address'),
    vehicleType: z.enum(Object.keys(vehicleNames) as [VehicleType, ...VehicleType[]]),
    vehicleNumber: z.string().trim(),
    licenceLast4: z.string().trim(),
    licenceExpiresOn: z.string(),
  })
  .superRefine((value, context) => {
    const problem = (path: string, message: string) => context.addIssue({ code: 'custom', path: [path], message });
    if (needsPlate(value.vehicleType) && !value.vehicleNumber) problem('vehicleNumber', 'Enter the number of your vehicle');
    if (value.vehicleType === 'bicycle' || !value.vehicleNumber) return;
    if (!/^[a-z0-9]{4}$/i.test(value.licenceLast4)) problem('licenceLast4', 'Enter only the last 4 characters');
    if (!value.licenceExpiresOn) problem('licenceExpiresOn', 'Enter the date on which your licence expires');
  });

interface RiderFormProps {
  rider: Rider | null;
  onSaved: (rider: Rider) => void;
}

function Fields({ rider, areas, onSaved }: RiderFormProps & { areas: ServiceArea[] }) {
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      areaName: rider?.areaName ?? (areas.length === 1 ? areas[0]!.name : ''),
      address: rider?.address ?? '',
      vehicleType: rider?.vehicleType ?? ('motorcycle' as VehicleType),
      vehicleNumber: rider?.vehicleNumber ?? '',
      licenceLast4: rider?.licenceLast4 ?? '',
      licenceExpiresOn: rider?.licenceExpiresOn ?? '',
    },
  });
  const { errors } = form.formState;
  const [type, plate] = form.watch(['vehicleType', 'vehicleNumber']);
  const hasPlate = type !== 'bicycle';
  const hasLicence = needsPlate(type) || (hasPlate && plate.trim() !== '');
  const { onSubmit, error, busy } = useSubmit(form, async ({ areaName, address, vehicleType, ...vehicle }) => {
    onSaved(await saveRiderProfile({ areaName, address, vehicleType, ...(hasPlate && vehicle.vehicleNumber ? vehicle : {}) }));
  });
  const isChecked = rider?.verificationStatus === 'submitted' || rider?.verificationStatus === 'approved';
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {isChecked ? <Notice tone="wait">If you change your vehicle or licence, an administrator must check you again before you can deliver.</Notice> : null}
      <SelectField label="Area where you deliver" error={errors.areaName?.message} {...form.register('areaName')}>
        <option value="">Choose an area</option>
        {areas.map(({ name }) => (
          <option key={name}>{name}</option>
        ))}
      </SelectField>
      <TextArea label="Your home address" rows={3} maxLength={500} error={errors.address?.message} {...form.register('address')} />
      <SelectField label="Vehicle" error={errors.vehicleType?.message} {...form.register('vehicleType')}>
        {Object.entries(vehicleNames).map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </SelectField>
      {hasPlate ? (
        <TextField
          label={needsPlate(type) ? 'Vehicle number, such as TS09AB1234' : 'Vehicle number (if it has one)'}
          autoCapitalize="characters"
          maxLength={20}
          error={errors.vehicleNumber?.message}
          {...form.register('vehicleNumber')}
        />
      ) : null}
      {hasLicence ? (
        <>
          <TextField label="Last 4 characters of your driving licence" maxLength={4} error={errors.licenceLast4?.message} {...form.register('licenceLast4')} />
          <TextField label="Licence valid until" type="date" min={todayInIndia()} error={errors.licenceExpiresOn?.message} {...form.register('licenceExpiresOn')} />
        </>
      ) : null}
      {error ? <ErrorState error={error} /> : null}
      <Button type="submit" disabled={busy}>
        Save details
      </Button>
    </form>
  );
}

export function RiderForm(props: RiderFormProps) {
  const areas = useQuery({ queryKey: ['service-areas'], queryFn: ({ signal }) => getServiceAreas(signal), staleTime: Infinity });
  return (
    <QueryState query={areas} label="Loading the areas">
      {(list) => <Fields {...props} areas={list} />}
    </QueryState>
  );
}
