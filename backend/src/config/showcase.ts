/**
 * Rules of the public showcase (SHOWCASE_MODE). The password is not a secret: the sign-in page shows it, so that visitors
 * can try every role. It must stay the same as in frontend/src/services/showcase.ts.
 */
export const showcasePassword = 'pharma-showcase';
const demoEmail = /^(customer|pharmacy[23]?|rider2?|admin2?)@example\.com$/;
export const isDemoEmail = (email: string | null | undefined) => demoEmail.test(email ?? '');
