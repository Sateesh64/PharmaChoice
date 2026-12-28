const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

const time = new Intl.DateTimeFormat('en-IN', { timeStyle: 'short', timeZone: 'Asia/Kolkata' });
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export const formatTime = (iso: string) => time.format(new Date(iso));
/** For showing only. All sums are made by the API. */
export const formatMoney = (amount: string) => rupees.format(Number(amount));
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
export const formatPhone = (phone: string) => phone.replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2');

/** "Chrome on Windows" from the long text a browser sends. */
export function describeDevice(userAgent: string | null): string {
  if (!userAgent) return 'Unknown device';
  const browser = /Edg\//.test(userAgent) ? 'Edge' : /Firefox\//.test(userAgent) ? 'Firefox' : /Chrome\//.test(userAgent) ? 'Chrome' : /Safari\//.test(userAgent) ? 'Safari' : 'Browser';
  const system = /Android/.test(userAgent) ? 'Android' : /iPhone|iPad/.test(userAgent) ? 'iPhone or iPad' : /Windows/.test(userAgent) ? 'Windows' : /Mac OS/.test(userAgent) ? 'Mac' : /Linux/.test(userAgent) ? 'Linux' : 'an unknown system';
  return `${browser} on ${system}`;
}

export const oneLineAddress = (address: { line1: string; line2?: string | undefined; city: string; pincode: string }) =>
  [address.line1, address.line2, `${address.city} ${address.pincode}`].filter(Boolean).join(', ');
export const formatDistance = (meters: number) => (meters < 950 ? `${Math.max(100, Math.round(meters / 100) * 100)} m` : `${(meters / 1000).toFixed(1)} km`);
export const formatDate = (isoDate: string) =>
  new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(isoDate));

/** Ends words that somebody typed with exactly one full stop. */
export const asSentence = (text: string) => `${text.trim().replace(/[.\s]+$/, '')}.`;
/** The date in India as 2026-12-22, whatever the time zone of the device. */
export const todayInIndia = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
