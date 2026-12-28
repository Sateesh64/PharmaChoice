import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { root } from '../settings.mjs';
import { inspect } from './inspect';
import { expect, roles, test, visitor, type Role } from './people';

const visitorPages = ['/', '/login', '/register', '/forgot-password', '/privacy', '/status', '/admin-invitation', '/nothing-here'];

const isReady = async (page: Page) => {
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(page.locator('.motion-safe\\:animate-pulse')).toHaveCount(0);
};

test('pages for visitors fit every screen and are accessible', async ({ browser }) => {
  const { page, context, problems: errors } = await visitor(browser);
  const problems: string[] = [];
  for (const address of visitorPages) {
    await page.goto(address);
    await isReady(page);
    problems.push(...(await inspect(page, address)));
  }
  await context.close();
  expect([...problems, ...errors]).toEqual([]);
});

/** The addresses of a role as they stand in the code, such as "/admin/orders/:id". A new page is tested without a change here. */
function routesOf(role: Role): string[] {
  const code = readFileSync(path.join(root, `frontend/src/routes/${role[0]!.toUpperCase()}${role.slice(1)}Area.tsx`), 'utf8');
  return [...code.matchAll(/path="([^*"]+)"/g)].map(([, route]) => `/${role}/${route!.replace(/:\w+/, ':id')}`);
}
const patternOf = (address: string) => address.split('?')[0]!.replace(/[0-9A-HJKMNP-TV-Z]{26}/g, ':id');

for (const role of roles) {
  test(`every page of the ${role} fits every screen and is accessible`, async ({ people }) => {
    test.setTimeout(240_000);
    const { page, problems: errors } = people[role];
    errors.length = 0;
    const problems: string[] = [];
    const waiting = routesOf(role);
    /** One real address for each page with an ID, found by following the links as a person would. */
    const known = new Map(waiting.filter((route) => !route.includes(':')).map((route) => [route, route]));
    const seen = new Set<string>();
    for (;;) {
      const next = [...known].find(([route]) => !seen.has(route));
      if (!next) break;
      const [route, address] = next;
      seen.add(route);
      await page.goto(address);
      await isReady(page);
      problems.push(...(await inspect(page, route)));
      for (const link of await page.locator(`a[href^="/${role}/"]`).evaluateAll((links) => links.map((each) => each.getAttribute('href')!))) {
        if (!known.has(patternOf(link))) known.set(patternOf(link), link);
      }
    }
    seen.add('/rider/deliveries/:id'); // only a running delivery has a link, so the order test looks at this page
    expect(waiting.filter((route) => !seen.has(route)), 'pages that no link leads to').toEqual([]);
    expect([...problems, ...errors]).toEqual([]);
  });
}
