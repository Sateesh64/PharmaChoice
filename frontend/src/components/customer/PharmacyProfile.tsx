import { useQuery } from '@tanstack/react-query';
import { getPharmacyProfile } from '../../services/customer.service';
import { days, type Day } from '../../types/pharmacy';
import { formatDateTime } from '../../utils/format';
import { QueryState } from '../common/QueryState';
import { Stars } from '../common/Stars';

/** Licence, hours and what other customers said, so that somebody can choose with care. */
export function PharmacyProfile({ pharmacyId }: { pharmacyId: string }) {
  const profile = useQuery({ queryKey: ['pharmacy', pharmacyId], queryFn: ({ signal }) => getPharmacyProfile(pharmacyId, signal) });
  return (
    <QueryState query={profile} label="Loading the pharmacy">
      {(pharmacy) => (
        <div className="flex flex-col gap-3 rounded-lg bg-ground p-3.5 text-sm">
          <p>{pharmacy.address}</p>
          <p>
            Drug licence {pharmacy.licenceNumbers.join(', ')}. Pharmacist: {pharmacy.pharmacistName}
          </p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5">
            {(Object.keys(days) as Day[]).map((day) => (
              <div key={day} className="contents">
                <dt className="text-muted">{days[day]}</dt>
                <dd>{pharmacy.openingHours[day]?.map(([from, to]) => `${from} to ${to}`).join(', ') || 'Closed'}</dd>
              </div>
            ))}
          </dl>
          {pharmacy.reviews.length ? (
            <ul className="flex flex-col gap-2 border-t border-line pt-3">
              {pharmacy.reviews.map((review, index) => (
                <li key={index} className="flex flex-col">
                  <span className="flex flex-wrap gap-2">
                    <Stars rating={review.rating} />
                    <span className="text-muted">{formatDateTime(review.createdAt)}</span>
                  </span>
                  {review.comment ? <span>{review.comment}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted">No reviews yet.</p>
          )}
        </div>
      )}
    </QueryState>
  );
}
