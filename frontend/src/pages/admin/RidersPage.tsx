import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PagedList } from '../../components/common/PagedList';
import { StatusBadge } from '../../components/common/StatusBadge';
import { SelectField } from '../../components/forms/SelectField';
import { TextField } from '../../components/forms/TextField';
import { businessStatus } from '../../components/pharmacy/businessStatus';
import { useDebounced } from '../../hooks/useDebounced';
import { usePages } from '../../hooks/usePages';
import { getRiders } from '../../services/rider.service';
import { vehicleNames } from '../../types/rider';

export function RidersPage() {
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState('');
  const q = useDebounced(text.trim());
  const status = params.get('status') ?? '';
  const riders = usePages(['admin', 'riders', 'list'], getRiders, { q, status });
  return (
    <>
      <h1 className="page-title">Riders</h1>
      <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
        <TextField label="Search by name, mobile number or vehicle number" type="search" value={text} onChange={(event) => setText(event.target.value)} />
        <SelectField label="Show" value={status} onChange={(event) => setParams(event.target.value ? { status: event.target.value } : {}, { replace: true })}>
          <option value="">All</option>
          {Object.entries(businessStatus).map(([value, { label }]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>
      <PagedList query={riders} label="Loading riders" empty="No rider matches this.">
        {(rider) => (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col">
              <Link to={`/admin/riders/${rider.id}`} className="flex min-h-11 items-center text-link">
                {rider.fullName}
              </Link>
              <span className="text-sm text-muted">
                {rider.areaName}, {vehicleNames[rider.vehicleType].toLowerCase()} {rider.vehicleNumber}
                {rider.isOnline ? ', online now' : ''}
              </span>
            </div>
            <StatusBadge tone={businessStatus[rider.verificationStatus].tone}>{businessStatus[rider.verificationStatus].label}</StatusBadge>
          </div>
        )}
      </PagedList>
    </>
  );
}
