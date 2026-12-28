import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/common/Button';
import { PagedList } from '../../components/common/PagedList';
import { Stars } from '../../components/common/Stars';
import { StatusBadge } from '../../components/common/StatusBadge';
import { SelectField } from '../../components/forms/SelectField';
import { ReasonDialog } from '../../components/modals/ReasonDialog';
import { useFilters } from '../../hooks/useFilters';
import { usePages } from '../../hooks/usePages';
import { getReviews, hideReview } from '../../services/management.service';
import type { AdminReview } from '../../types/admin';
import { asSentence, formatDateTime } from '../../utils/format';

export function ReviewsPage() {
  const [filter, change] = useFilters(['subject', 'rating']);
  const [open, setOpen] = useState<AdminReview>();
  const queryClient = useQueryClient();
  const reviews = usePages(['admin', 'reviews'], getReviews, filter);
  const verb = open?.isHidden ? 'Show' : 'Hide';
  return (
    <>
      <h1 className="page-title">Reviews</h1>
      <p className="text-muted">Customers see the reviews of pharmacies without a name. Only administrators read those about riders.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:max-w-xl">
        <SelectField label="About" value={filter.subject} onChange={(event) => change('subject', event.target.value)}>
          <option value="">All</option>
          <option value="pharmacy">Pharmacies</option>
          <option value="rider">Riders</option>
        </SelectField>
        <SelectField label="Stars" value={filter.rating} onChange={(event) => change('rating', event.target.value)}>
          <option value="">All</option>
          {[1, 2, 3, 4, 5].map((rating) => (
            <option key={rating}>{rating}</option>
          ))}
        </SelectField>
      </div>
      <PagedList query={reviews} label="Loading reviews" empty="No reviews here.">
        {(review) => (
          <>
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                {review.subjectName} ({review.subject})
              </span>
              <span className="flex items-center gap-3">
                {review.isHidden ? <StatusBadge tone="bad">Hidden</StatusBadge> : null}
                <Stars rating={review.rating} />
              </span>
            </span>
            {review.comment ? <p>{review.comment}</p> : <p className="text-muted">No words.</p>}
            {review.hiddenReason ? <p className="text-sm text-bad-ink">Hidden because: {asSentence(review.hiddenReason)}</p> : null}
            <span className="text-sm text-muted">
              Order{' '}
              <Link to={`/admin/orders/${review.requestId}`} className="text-link">
                {review.requestNumber}
              </Link>
              , {formatDateTime(review.createdAt)}
            </span>
            <span>
              <Button look="secondary" aria-label={`${review.isHidden ? 'Show again' : 'Hide'}: the review of ${review.requestNumber}`} onClick={() => setOpen(review)}>
                {review.isHidden ? 'Show again' : 'Hide'}
              </Button>
            </span>
          </>
        )}
      </PagedList>
      {open ? (
        <ReasonDialog
          title={`${verb} this review?`}
          message={open.isHidden ? 'It counts in the rating again.' : 'For insults, private details or medical claims. It no longer counts in the rating. A bad rating alone is not a reason.'}
          label="Reason, for the log"
          confirmLabel={verb}
          onConfirm={async (reason) => {
            await hideReview(open.id, !open.isHidden, reason);
            await queryClient.invalidateQueries({ queryKey: ['admin', 'reviews'] });
          }}
          onClose={() => setOpen(undefined)}
        />
      ) : null}
    </>
  );
}
