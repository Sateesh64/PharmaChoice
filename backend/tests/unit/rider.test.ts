import { describe, expect, it } from 'vitest';
import { isPossibleMove, metersBetween, minutesFor } from '../../src/utils/geo.js';
import { newQrIdentity, qrTextOf, readQrText } from '../../src/utils/qrToken.js';
import { riderScore } from '../../src/utils/riderScore.js';
import { profileBody } from '../../src/validators/rider.validator.js';

const ameerpet = { latitude: 17.4375, longitude: 78.4483 };
const panjagutta = { latitude: 17.4254, longitude: 78.4505 };

describe('distances', () => {
  it('measures in metres and gives a rough time', () => {
    expect(metersBetween(ameerpet, ameerpet)).toBe(0);
    expect(metersBetween(ameerpet, panjagutta)).toBeGreaterThan(1300);
    expect(metersBetween(ameerpet, panjagutta)).toBeLessThan(1400);
    expect(minutesFor(0)).toBe(1);
    expect(minutesFor(5000)).toBe(21); // 7 km by road at 20 km/h
  });

  it('refuses a jump, and accepts the same distance after enough time', () => {
    const far = { latitude: 17.6, longitude: 78.4483 }; // 18 km away
    expect(isPossibleMove({ ...ameerpet, at: 0 }, { ...far, at: 5_000 })).toBe(false);
    expect(isPossibleMove({ ...ameerpet, at: 0 }, { ...far, at: 600_000 })).toBe(true);
    expect(isPossibleMove({ ...ameerpet, at: 0 }, { latitude: 17.4377, longitude: 78.4484, at: 0 })).toBe(true); // GPS noise
  });
});

describe('the score of a rider', () => {
  const rider = { distanceMeters: 1000, ratingAverage: 5, ratingCount: 50, offersReceived: 100, offersAccepted: 100, minutesSinceDelivery: 60 };

  it('adds up as designed', () => {
    expect(riderScore({ ...rider, distanceMeters: 0 }, 2000)).toBe(1);
    expect(riderScore(rider, 2000)).toBe(0.75);
    expect(riderScore({ ...rider, minutesSinceDelivery: 0, offersAccepted: 0 }, 2000)).toBe(0.45);
  });

  it('gives new riders average values, so they get work too', () => {
    const beginner = { distanceMeters: 1000, ratingAverage: 0, ratingCount: 0, offersReceived: 0, offersAccepted: 0, minutesSinceDelivery: null };
    expect(riderScore(beginner, 2000)).toBe(0.68); // 0.25 + 0.16 + 0.12 + 0.15
  });
});

describe('the text in a QR code', () => {
  it('is signed, random, and says nothing about the pharmacy', () => {
    const identity = newQrIdentity();
    const text = qrTextOf(identity);
    expect(text).toMatch(/^PCQR\.2\.[\w-]{43}\.[\w-]{43}$/); // the newest secret
    expect(readQrText(text)).toEqual(identity);
    expect(qrTextOf(newQrIdentity())).not.toBe(text);
  });

  it('still reads codes signed with an older secret', () => {
    const old = { ...newQrIdentity(), keyVersion: 1 };
    expect(readQrText(qrTextOf(old))).toEqual(old);
  });

  it('refuses anything that was changed or made elsewhere', () => {
    const text = qrTextOf(newQrIdentity());
    const [prefix, version, token, signature] = text.split('.') as [string, string, string, string];
    const other = newQrIdentity().tokenId;
    for (const forged of [
      `${prefix}.${version}.${other}.${signature}`,
      `${prefix}.1.${token}.${signature}`,
      `${prefix}.9.${token}.${signature}`,
      `${prefix}.${version}.${token}`,
      `${prefix}.${version}.${token}.${'A'.repeat(43)}`,
      'https://example.com',
      '',
    ]) expect(readQrText(forged), forged).toBeUndefined();
  });
});

describe('a rider profile', () => {
  const base = { areaName: 'Hyderabad', address: 'Road 1' };
  const problems = (value: object) => profileBody.safeParse(value).error?.issues.map(({ path }) => path.join('.')) ?? [];

  it('needs a number and a licence for a motorcycle, and nothing for a bicycle', () => {
    expect(problems({ ...base, vehicleType: 'motorcycle' })).toEqual(['vehicleNumber']);
    expect(problems({ ...base, vehicleType: 'electric', vehicleNumber: 'TS 09 AB 1234' })).toEqual(['licenceLast4', 'licenceExpiresOn']);
    expect(profileBody.parse({ ...base, vehicleType: 'bicycle', licenceLast4: '1234' })).toMatchObject({ vehicleNumber: null, licenceLast4: null });
    expect(profileBody.parse({ ...base, vehicleType: 'electric' })).toMatchObject({ vehicleNumber: null });
  });

  it('takes only the last characters of a licence, and a plausible number', () => {
    const scooter = { ...base, vehicleType: 'scooter', vehicleNumber: 'ts-09 ab 1234', licenceLast4: '9876', licenceExpiresOn: '2099-01-01' };
    expect(profileBody.parse(scooter)).toMatchObject({ vehicleNumber: 'TS09AB1234' });
    expect(problems({ ...scooter, licenceLast4: 'TS0920110001234' })).toContain('licenceLast4');
    expect(problems({ ...scooter, vehicleNumber: 'HELLO' })).toContain('vehicleNumber');
    expect(problems({ ...scooter, licenceExpiresOn: '2020-01-01' })).toContain('licenceExpiresOn');
  });
});
