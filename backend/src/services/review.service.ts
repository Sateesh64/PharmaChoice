import { supportPolicy } from '../config/supportPolicy.js';
import { findLiveAssignment } from '../repositories/assignment.repository.js';
import { insertAudit } from '../repositories/audit.repository.js';
import { findBusiness } from '../repositories/business.repository.js';
import { findCustomerRequest, findDeliveredAt, type StoredRequest } from '../repositories/request.repository.js';
import { findLiveReservation } from '../repositories/reservation.repository.js';
import * as reviews from '../repositories/review.repository.js';
import type { Review, ReviewSubject } from '../repositories/review.repository.js';
import type { Client, User } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { AppError, notFound } from '../utils/errors.js';
import { isOpenAt } from '../utils/openingHours.js';
import { withTransaction } from '../utils/transaction.js';

const reviewView = (review: Review) => ({
  subject: review.subject,
  rating: review.rating,
  ...(review.comment ? { comment: review.comment } : {}),
  createdAt: review.createdAt.toISOString(),
});

const adminView = (review: Review) => ({
  id: String(review.id),
  ...reviewView(review),
  subjectName: review.subjectName,
  requestId: review.requestPublicId,
  requestNumber: review.requestNumber,
  isHidden: review.isHidden,
  ...(review.hiddenReason ? { hiddenReason: review.hiddenReason } : {}),
});

// ---------------------------------------------------------------- Customers

async function openSubjects(db: Queryable, request: StoredRequest, given: Review[]): Promise<ReviewSubject[]> {
  if (request.status !== 'delivered') return [];
  const deliveredAt = await findDeliveredAt(db, request.id);
  if (!deliveredAt || Date.now() - deliveredAt.getTime() > supportPolicy.reviewDays * 86_400_000) return [];
  return (['pharmacy', 'rider'] as const).filter((subject) => !given.some((review) => review.subject === subject));
}

/** What the customer said about an order, and what they can still rate. */
export async function reviewsOfRequest(db: Queryable, request: StoredRequest) {
  const given = await reviews.searchReviews(db, { requestId: request.id, offset: 0, limit: 2 });
  return { reviews: given.map(reviewView), canReview: await openSubjects(db, request, given) };
}

/** Only the customer of a delivered order can rate, once for the pharmacy and once for the rider. */
export async function review({ db }: Dependencies, user: User, requestId: string, input: { subject: ReviewSubject; rating: number; comment: string | null }) {
  return withTransaction(db, async (tx) => {
    const request = await findCustomerRequest(tx, user.id, requestId, { lock: true });
    if (!request) throw notFound('This request was not found');
    const given = await reviews.searchReviews(tx, { requestId: request.id, offset: 0, limit: 2 });
    if (given.some(({ subject }) => subject === input.subject)) throw new AppError(409, 'ALREADY_REVIEWED', 'You have already rated this');
    if (!(await openSubjects(tx, request, given)).includes(input.subject)) {
      throw new AppError(409, 'WRONG_STATUS', `You can rate an order in the ${supportPolicy.reviewDays} days after its delivery`);
    }
    const about =
      input.subject === 'pharmacy'
        ? { pharmacyId: (await findLiveReservation(tx, request.id))!.pharmacyId, riderId: null }
        : { pharmacyId: null, riderId: (await findLiveAssignment(tx, request.id))!.riderId };
    const id = await reviews.insertReview(tx, { requestId: request.id, reviewerId: user.id, ...about, rating: input.rating, comment: input.comment });
    await reviews.updateRating(tx, about);
    return reviewView((await reviews.findReview(tx, id))!);
  });
}

/** A pharmacy as customers see it. Reviews carry no name, because an order is about somebody's health. */
export async function getPharmacyProfile({ db }: Dependencies, publicId: string) {
  const pharmacy = await findBusiness(db, publicId);
  if (pharmacy?.verificationStatus !== 'approved') throw notFound('This pharmacy was not found');
  const latest = await reviews.searchReviews(db, { pharmacyId: pharmacy.id, isHidden: false, offset: 0, limit: 20 });
  return {
    id: pharmacy.publicId,
    name: pharmacy.name,
    address: [pharmacy.line1, pharmacy.line2, `${pharmacy.city} ${pharmacy.pincode}`].filter(Boolean).join(', '),
    licenceNumbers: [pharmacy.licenceNumber20, pharmacy.licenceNumber21].filter((number) => number !== null),
    pharmacistName: pharmacy.pharmacistName,
    openingHours: pharmacy.openingHours,
    isOpen: isOpenAt(pharmacy.openingHours),
    ratingAverage: pharmacy.ratingAverage,
    ratingCount: pharmacy.ratingCount,
    reviews: latest.map(reviewView),
  };
}

// ---------------------------------------------------------------- Administrators

export async function listForAdmin(
  { db }: Dependencies,
  { cursor, limit, ...search }: { rating?: number | undefined; subject?: ReviewSubject | undefined; cursor: number; limit: number },
) {
  const found = await reviews.searchReviews(db, { ...search, offset: cursor, limit: limit + 1 });
  return { items: found.slice(0, limit).map(adminView), nextCursor: found.length > limit ? String(cursor + limit) : null };
}

/** For insults, private details or medical claims. A hidden review stays in the database and no longer counts in the average. */
export async function setHidden({ db }: Dependencies, admin: User, id: number, input: { isHidden: boolean; reason: string }, client: Client) {
  return withTransaction(db, async (tx) => {
    const found = await reviews.findReview(tx, id);
    if (!found) throw notFound('This review was not found');
    await reviews.setHidden(tx, id, input.isHidden, input.reason);
    await reviews.updateRating(tx, found);
    await insertAudit(tx, {
      actorId: admin.id,
      action: input.isHidden ? 'review.hide' : 'review.show',
      entityType: 'review',
      entityId: id,
      after: { reason: input.reason },
      ip: client.ip,
    });
    return adminView((await reviews.findReview(tx, id))!);
  });
}
