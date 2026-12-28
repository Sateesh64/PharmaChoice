import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { reviewOrder } from '../../services/customer.service';
import type { RequestDetails, Review } from '../../types/customer';
import { useSubmit } from '../../utils/forms';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { ErrorState } from '../common/ErrorState';
import { Stars } from '../common/Stars';
import { TextArea } from '../forms/TextArea';

const words = ['Very bad', 'Bad', 'All right', 'Good', 'Very good'];

function ReviewForm({ requestId, subject, name, onSaved }: { requestId: string; subject: Review['subject']; name: string; onSaved: () => Promise<unknown> }) {
  const [rating, setRating] = useState(0);
  const form = useForm({ defaultValues: { comment: '' } });
  const { onSubmit, error, busy } = useSubmit(form, async ({ comment }) => {
    await reviewOrder(requestId, { subject, rating, comment });
    await onSaved();
  });
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3 border-b border-line pb-4 last:border-0 last:pb-0">
      <fieldset className="flex flex-col gap-1">
        <legend className="font-semibold">{name}</legend>
        <span className="flex items-center">
          {words.map((word, index) => (
            <label key={word} className="relative flex size-11 cursor-pointer items-center justify-center rounded-lg text-3xl has-focus-visible:outline-3 has-focus-visible:outline-brand">
              <input type="radio" name={`rating-${subject}`} className="sr-only" checked={rating === index + 1} onChange={() => setRating(index + 1)} />
              <span aria-hidden className={index < rating ? 'text-wait-ink' : 'text-control'}>
                {index < rating ? '★' : '☆'}
              </span>
              <span className="sr-only">
                {index + 1} of 5 stars, {word.toLowerCase()}
              </span>
            </label>
          ))}
          <span aria-hidden className="pl-2 text-sm text-muted">
            {words[rating - 1] ?? ''}
          </span>
        </span>
      </fieldset>
      {rating ? (
        <>
          <TextArea
            label={subject === 'pharmacy' ? 'What should others know? (optional)' : 'Anything we should know? (optional)'}
            maxLength={500}
            error={form.formState.errors.comment?.message}
            {...form.register('comment')}
          />
          <p className="text-sm text-muted">
            {subject === 'pharmacy' ? 'Other customers can read this without your name. Do not write about your health.' : 'Only PharmaChoice reads this, not the rider.'}
          </p>
          {error ? <ErrorState error={error} /> : null}
          <Button type="submit" className="self-start" disabled={busy}>
            Send
          </Button>
        </>
      ) : null}
    </form>
  );
}

export function ReviewCard({ request, refresh }: { request: RequestDetails; refresh: () => Promise<unknown> }) {
  const { reviews, canReview } = request;
  if (!reviews.length && !canReview.length) return null;
  const nameOf = (subject: Review['subject']) => (subject === 'pharmacy' ? (request.pharmacy?.name ?? 'The pharmacy') : 'The rider');
  return (
    <Card title={canReview.length ? 'How was it?' : 'Your rating'}>
      {canReview.map((subject) => (
        <ReviewForm key={subject} requestId={request.id} subject={subject} name={nameOf(subject)} onSaved={refresh} />
      ))}
      {reviews.map((review) => (
        <div key={review.subject} className="flex flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{nameOf(review.subject)}</span>
            <Stars rating={review.rating} />
          </span>
          {review.comment ? <span className="text-muted">{review.comment}</span> : null}
        </div>
      ))}
    </Card>
  );
}
