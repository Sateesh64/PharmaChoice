/** Limits for notifications, announcements, chat and the live connection. */
export const notificationPolicy = {
  /** Events are handled at once. This finds what was left over, for example after a restart. */
  sweepSeconds: 5,
  maxTries: 3,
  retrySeconds: 60,
  /** One round of push messages and emails. */
  sendBatch: 50,
  /** A push message that a phone could not receive is dropped after this time. An offer to a rider is worthless much sooner. */
  pushSeconds: 3600,
  offerPushSeconds: 30,
  devicesPerPerson: 10,
  keepNotificationsDays: 90,
  keepEventsDays: 7,
  announcementsPerDay: 20,
} as const;

export const chatPolicy = {
  maxLength: 1000,
  messagesPerMinute: 20,
  pageSize: 30,
} as const;

export const livePolicy = {
  /** Open pages of one person on one server. */
  connectionsPerPerson: 20,
  /** A browser has nothing to send, so a large message is an attack. */
  maxMessageBytes: 4096,
} as const;
