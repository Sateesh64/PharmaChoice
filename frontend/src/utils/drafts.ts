/** Unsent medicine lists are kept in this tab only, under one key for each person. */
export const DRAFT_PREFIX = 'pharmachoice.draft.';

/** Called on sign-out. */
export function forgetDrafts(): void {
  for (const key of Object.keys(sessionStorage)) if (key.startsWith(DRAFT_PREFIX)) sessionStorage.removeItem(key);
}
