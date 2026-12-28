import type { SentPoint } from '../types/rider';
import { ApiError } from './apiClient';
import { isShowcase, showcasePosition, showcaseTarget } from './showcase';

const messages = {
  denied: 'Your browser does not share your position. Allow location for this website in the settings of your browser, then try again',
  failed: 'We could not find your position. Turn on GPS, go near a window or outside, and try again',
  missing: 'This browser cannot share your position. Use a phone with an up-to-date browser and a secure (https) address',
};

/** Asks the device once. The first time, the browser asks the person for permission. */
export function findPosition({ isPrecise = true, maximumAge = 0, timeout = 15_000 } = {}): Promise<SentPoint> {
  if (isShowcase) return Promise.resolve({ ...showcasePosition(), accuracyMeters: 10, recordedAt: new Date().toISOString() });
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new ApiError(messages.missing, { code: 'POSITION_DENIED' }));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) =>
        resolve({
          latitude: Number(coords.latitude.toFixed(6)),
          longitude: Number(coords.longitude.toFixed(6)),
          accuracyMeters: Math.round(coords.accuracy),
          recordedAt: new Date(timestamp).toISOString(),
        }),
      ({ code }) => reject(code === 1 ? new ApiError(messages.denied, { code: 'POSITION_DENIED' }) : new ApiError(messages.failed, { code: 'POSITION_FAILED' })),
      { enableHighAccuracy: isPrecise, maximumAge, timeout },
    );
  });
}
export const findPlace = async () => {
  if (isShowcase) return showcaseTarget();
  const { latitude, longitude } = await findPosition();
  return { latitude, longitude };
};
