/** Security limits for sign-in. They are fixed in code on purpose: weakening one should need a code review. */
export const authPolicy = {
  accessTokenMinutes: 15,
  refreshTokenDays: 30,
  /** Two tabs can refresh at the same moment, and a reply can be lost. A replaced token still works this long. */
  refreshReuseGraceSeconds: 10,
  code: { lifeMinutes: 5, maxAttempts: 5, resendSeconds: 30, perContactPerHour: 5, perAddressPerHour: 30 },
  resetTokenMinutes: 10,
  invitationHours: 48,
  invitationsPerDay: 10,
  password: { minLength: 10, maxBytes: 72, maxFailures: 5, lockMinutes: 15 },
  /** Tries from one network address in 15 minutes. Generous, because a whole office can share one address. */
  signInTriesPerAddress: 50,
  /** Must match the version shown on the website's privacy page. */
  privacyVersion: '2026-12-draft',
} as const;
