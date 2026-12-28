export type Contact = { channel: 'sms' | 'email'; value: string };

/** Accepts the ways people in India type a mobile number, and returns +91 followed by 10 digits. */
export function normalizePhone(input: string): string | undefined {
  const digits = input.replace(/[\s()-]/g, '');
  const match = /^(?:\+91|91|0)?([6-9]\d{9})$/.exec(digits);
  return match ? `+91${match[1]}` : undefined;
}

export function normalizeEmail(input: string): string | undefined {
  const email = input.trim().toLowerCase();
  return email.length <= 190 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : undefined;
}

export function parseContact(input: string): Contact | undefined {
  if (input.includes('@')) {
    const email = normalizeEmail(input);
    return email ? { channel: 'email', value: email } : undefined;
  }
  const phone = normalizePhone(input);
  return phone ? { channel: 'sms', value: phone } : undefined;
}

/** Enough for the owner to recognise it, and not enough for anyone else. */
export function maskContact({ channel, value }: Contact): string {
  if (channel === 'sms') return `+91 ••••••${value.slice(-4)}`;
  const [name = '', domain = ''] = value.split('@');
  return `${name.slice(0, 1)}•••@${domain}`;
}
