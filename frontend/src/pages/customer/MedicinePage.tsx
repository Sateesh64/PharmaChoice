import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { BackLink } from '../../components/common/BackLink';
import { Card } from '../../components/common/Card';
import { Notice } from '../../components/common/Notice';
import { QueryState } from '../../components/common/QueryState';
import { AddMedicineButton, MedicinePicture, RuleBadge } from '../../components/customer/medicineParts';
import { getAlternatives, getMedicine } from '../../services/customer.service';

function Fact({ name, value }: { name: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{name}</dt>
      <dd className="text-right font-semibold">{value}</dd>
    </div>
  );
}

export function MedicinePage() {
  const { medicineId = '' } = useParams();
  const medicine = useQuery({ queryKey: ['medicine', medicineId], queryFn: ({ signal }) => getMedicine(medicineId, signal) });
  const others = useQuery({ queryKey: ['alternatives', medicineId], queryFn: ({ signal }) => getAlternatives(medicineId, signal) });
  return (
    <>
      <BackLink to="/customer/medicines">Back to search</BackLink>
      <QueryState query={medicine} label="Loading the medicine">
        {(item) => (
          <>
            <div className="flex flex-wrap items-start gap-4">
              {item.imageUrl ? null : <MedicinePicture medicine={item} />}
              <div className="flex min-w-48 flex-1 flex-col items-start gap-2">
                <h1 className="page-title">
                  {item.brandName} {item.strength}
                </h1>
                <RuleBadge rule={item.prescriptionRule} />
              </div>
              <AddMedicineButton medicine={item} />
            </div>
            {item.prescriptionRule === 'prohibited' ? <Notice tone="wait">This medicine is controlled. PharmaChoice does not supply it.</Notice> : null}
            {item.imageUrl ? <MedicinePicture medicine={item} isLarge /> : null}
            <Card>
              {item.description ? <p>{item.description}</p> : null}
              <dl className="flex flex-col gap-3">
                <Fact name="Contains" value={item.genericName} />
                <Fact name="Form" value={item.dosageForm} />
                <Fact name="Pack" value={item.packSize} />
                <Fact name="Made by" value={item.manufacturer} />
                <Fact name="Availability" value={item.listedNearby ? 'Listed by a pharmacy' : 'Not listed by a pharmacy yet'} />
              </dl>
              <p className="text-sm text-muted">Only the pharmacy can confirm stock and price. It does that in its quotation.</p>
            </Card>
          </>
        )}
      </QueryState>
      {others.data?.length ? (
        <Card title="Same contents, other makers">
          <ul className="flex flex-col divide-y divide-line">
            {others.data.map((other) => (
              <li key={other.id} className="flex items-center justify-between gap-3 py-2.5">
                <Link to={`/customer/medicines/${other.id}`} className="text-link">
                  {other.brandName} {other.strength}
                </Link>
                <span className="text-sm text-muted">{other.manufacturer}</span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">Ask your doctor or pharmacist before you change to another one.</p>
        </Card>
      ) : null}
    </>
  );
}
