/** Limits for complaints and reviews. */
export const supportPolicy = {
  complaintsPerDay: 10,
  repliesPerHour: 30,
  filesPerComplaint: 3,
  /** An answer after this many days needs a new complaint. */
  reopenDays: 7,
  /** After the delivery. Later, few people remember it well. */
  reviewDays: 30,
} as const;
