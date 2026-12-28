import type { ReactNode } from 'react';
import type { PaymentWithAttempts, Refund } from '../../types/finance';
import { asSentence, formatDateTime, formatMoney } from '../../utils/format';
import { StatusBadge } from '../common/StatusBadge';
import { refundWords } from './words';

export function TestMark({ isTest }: { isTest: boolean }) {
  return isTest ? <span className="text-sm font-semibold text-wait-ink">Test payment. No real money moved.</span> : null;
}

/** The first line of a payment, refund or settlement: what it is about, the amount and the status. */
export function MoneyHead({ title, amount, badge }: { title: ReactNode; amount: string; badge: { label: string; tone: 'good' | 'wait' | 'bad' } }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="font-semibold">{title}</span>
      <span className="flex flex-wrap items-center gap-3">
        <span className="font-semibold whitespace-nowrap">{formatMoney(amount)}</span>
        <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
      </span>
    </div>
  );
}

const results = { pending: 'waiting', succeeded: 'went through', failed: 'did not go through' };

export function PaymentFacts({ payment }: { payment: PaymentWithAttempts }) {
  return (
    <>
      <span className="text-sm text-muted">{payment.capturedAt ? `Paid ${formatDateTime(payment.capturedAt)}` : `Started ${formatDateTime(payment.createdAt)}`}</span>
      {payment.attempts.length ? (
        <ul className="text-sm text-muted">
          {payment.attempts.map((attempt) => (
            <li key={attempt.reference} className="break-words">
              {attempt.method ? `${attempt.method.toUpperCase()} ` : 'Payment '}
              {results[attempt.status]}
              {attempt.errorMessage ? `: ${attempt.errorMessage}` : ''}. Reference {attempt.reference}
            </li>
          ))}
        </ul>
      ) : null}
      <TestMark isTest={payment.isTest} />
    </>
  );
}

export function RefundFacts({ refund, title }: { refund: Refund; title?: ReactNode }) {
  return (
    <>
      <MoneyHead title={title ?? 'Refund'} amount={refund.amount} badge={refundWords[refund.status]} />
      <span>{asSentence(refund.reason)}</span>
      {refund.status === 'rejected' && refund.decisionReason ? <span>Answer: {asSentence(refund.decisionReason)}</span> : null}
      <span className="text-sm text-muted">
        {refund.completedAt
          ? `Sent back ${formatDateTime(refund.completedAt)}. Your bank may need some days to show it.`
          : `Asked for ${formatDateTime(refund.createdAt)}`}
      </span>
      <TestMark isTest={refund.isTest} />
    </>
  );
}

