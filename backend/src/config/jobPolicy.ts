/** How often background work runs, and how long unneeded records are kept. Time limits of orders are in the platform_settings table. */
export const jobPolicy = {
  /** Time limits are at most this late when nobody opens the order. */
  settleEverySeconds: 15,
  /** Offers to riders last seconds, not minutes, so their search is checked more often. */
  searchRidersEverySeconds: 5,
  offlineCheckMinutes: 1,
  releaseSettlementsMinutes: 10,
  cleanUpEveryMinutes: 60,
  /** Redis may be emptied. The timetable is written again this often, so the work starts again by itself. */
  renewTimetableMinutes: 5,
  /** An upload that no request or document used. Long enough to finish a form the next day. */
  keepUnusedFilesHours: 48,
  keepOldCodesHours: 24,
  keepOldSessionsDays: 7,
  /** Rows removed by one statement, so that a large clean-up never blocks others for long. */
  batchSize: 500,
} as const;
