type Settings = Record<string, string | undefined>;

/**
 * The headers a web server must send with the website. They follow from the settings in .env, so a service that is
 * not used is not allowed either. `npm run headers -w frontend` prints them.
 */
export function securityHeaders(settings: Settings): Record<string, string> {
  const isSameOrigin = settings.VITE_API_ORIGIN === 'same-origin'; // 'self' covers it, also for the live connection
  const api = isSameOrigin ? '' : new URL(settings.VITE_API_ORIGIN || 'http://localhost:4000').origin;
  const files = settings.VITE_FILE_ORIGIN ? new URL(settings.VITE_FILE_ORIGIN).origin : '';
  const hasMaps = Boolean(settings.VITE_GOOGLE_MAPS_KEY);
  const hasPush = Boolean(settings.VITE_FIREBASE_API_KEY);
  // From Google's guide, without 'unsafe-inline' for scripts:
  // https://developers.google.com/maps/documentation/javascript/content-security-policy
  const google = 'https://*.googleapis.com https://*.gstatic.com https://*.google.com';

  const policy: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", 'https://sdk.cashfree.com', hasMaps ? `${google} blob: 'unsafe-eval'` : ''],
    'style-src': ["'self'", hasMaps ? "'unsafe-inline' https://fonts.googleapis.com" : ''],
    'font-src': ["'self'", hasMaps ? 'https://fonts.gstatic.com' : ''],
    'img-src': ["'self'", 'data:', api, files, hasMaps ? `${google} https://*.googleusercontent.com` : ''],
    'connect-src': ["'self'", api, api.replace(/^http/, 'ws'), files, 'https://*.cashfree.com', hasMaps ? `${google} data: blob:` : hasPush ? 'https://*.googleapis.com' : ''],
    'worker-src': ["'self'", hasMaps ? 'blob:' : ''],
    'frame-src': ['https://*.cashfree.com', hasMaps ? 'https://*.google.com' : ''],
    'form-action': ["'self'", 'https://*.cashfree.com'],
    'base-uri': ["'none'"],
    'object-src': ["'none'"],
    'frame-ancestors': ["'none'"],
  };
  return {
    'Content-Security-Policy': Object.entries(policy)
      .map(([name, sources]) => `${name} ${sources.filter(Boolean).join(' ')}`)
      .join('; '),
    // The camera reads pharmacy codes, and the position finds pharmacies and guides riders.
    'Permissions-Policy': 'camera=(self), geolocation=(self), microphone=()',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    ...(isSameOrigin || api.startsWith('https:') ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
  };
}
