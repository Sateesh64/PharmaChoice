import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test as base, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { runFolder } from '../settings.mjs';

export type Role = 'customer' | 'pharmacy' | 'rider' | 'admin';
export const roles: Role[] = ['customer', 'pharmacy', 'rider', 'admin'];
export const phone = { width: 390, height: 780 };
export const desktop = { width: 1280, height: 900 };
/** Near the first demo pharmacy, and the place of the customer. */
export const atPharmacy = { latitude: 17.4376, longitude: 78.4484 };
export const atHome = { latitude: 17.4326, longitude: 78.4401 };

export interface Person {
  page: Page;
  context: BrowserContext;
  press: (name: string | RegExp) => Promise<void>;
  /** Errors of the page, and everything the security headers stopped. */
  problems: string[];
}

export const demoPassword = () => readFileSync(path.join(runFolder, 'password'), 'utf8');
/** Texts are simulated, so the code is in the log of the API. */
const codesSent = () => [...readFileSync(path.join(runFolder, 'api.log'), 'utf8').matchAll(/code is (\d{6})/g)].map(([, code]) => code!);
export async function nextCode(act: () => Promise<void>): Promise<string> {
  const before = codesSent().length;
  await act();
  await expect.poll(() => codesSent().length, { timeout: 3_000 }).toBeGreaterThan(before);
  return codesSent().at(-1)!;
}

export async function visitor(browser: Browser, viewport = phone, geolocation = atHome): Promise<Person> {
  const context = await browser.newContext({ viewport, geolocation, permissions: ['geolocation', 'camera', 'notifications'], reducedMotion: 'reduce' });
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`${page.url()}: ${error.message}`));
  page.on('console', (message) => {
    // A refused request is written here too. The tests check what the page shows for it.
    if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) problems.push(`${page.url()}: ${message.text()}`);
  });
  return { context, page, problems, press: (name) => page.getByRole('button', { name, exact: true }).click() };
}

export async function signIn({ page, press }: Person, role: Role): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Mobile number or email').fill(`${role}@example.com`);
  await page.getByLabel('Password').fill(demoPassword());
  if (role === 'admin') {
    // A second code within 30 seconds is refused. That happens when a test fails and everybody signs in again.
    let code = '';
    await expect(async () => {
      code = await nextCode(() => press('Sign in'));
    }).toPass({ intervals: [5_000], timeout: 60_000 });
    await page.getByLabel('6-digit code').fill(code);
    await press('Continue');
  } else await press('Sign in');
  await page.waitForURL(`**/${role}/dashboard`);
}

/** One signed-in browser window for each role, kept for a whole file. */
export const test = base.extend<object, { people: Record<Role, Person> }>({
  people: [
    async ({ browser }, use) => {
      const people = {
        customer: await visitor(browser),
        pharmacy: await visitor(browser, desktop),
        rider: await visitor(browser, phone, atPharmacy),
        admin: await visitor(browser, desktop),
      };
      for (const role of roles) await signIn(people[role], role);
      await use(people);
      for (const { context } of Object.values(people)) await context.close();
    },
    { scope: 'worker', timeout: 120_000 },
  ],
});
export { expect };
