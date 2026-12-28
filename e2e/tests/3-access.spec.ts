import type { Page } from '@playwright/test';
import { demoPassword, desktop, expect, roles, test, visitor } from './people';

test('a visitor is sent to sign in, and then to the page they wanted', async ({ browser }) => {
  const { page, context, press } = await visitor(browser);
  for (const role of roles) {
    await page.goto(`/${role}/account`);
    await expect(page).toHaveURL(/\/login/);
  }
  await page.goto('/customer/payments');
  await page.getByLabel('Mobile number or email').fill('customer@example.com');
  await page.getByLabel('Password').fill(demoPassword());
  await press('Sign in');
  await expect(page).toHaveURL(/\/customer\/payments/);
  await context.close();
});

for (const role of roles) {
  test(`the ${role} cannot open the pages of other roles by changing the address`, async ({ people }) => {
    const { page } = people[role];
    const refused: string[] = [];
    const listen = (response: { url: () => string; status: () => number }) => {
      if (/\/api\/v1\/(customer|pharmacy|rider|admin)\//.test(response.url()) && !response.url().includes(`/v1/${role}/`)) refused.push(`${response.status()} ${response.url()}`);
    };
    page.on('response', listen);
    for (const other of roles.filter((each) => each !== role)) {
      await page.goto(`/${other}/dashboard`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('This area is not for your account');
    }
    page.off('response', listen);
    expect(refused, 'nothing of another role is even asked for').toEqual([]);
  });
}

test('signing in works with the keyboard alone', async ({ browser }) => {
  const { page, context } = await visitor(browser, desktop);
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  const reach = async (label: string) => {
    for (let tries = 0; tries < 15; tries += 1) {
      await page.keyboard.press('Tab');
      if (await page.getByLabel(label).evaluate((field) => field === document.activeElement)) return;
    }
    throw new Error(`The Tab key does not reach "${label}"`);
  };
  await reach('Mobile number or email');
  expect(await hasVisibleFocus(page)).toBe(true);
  await page.keyboard.type('customer@example.com');
  await reach('Password');
  await page.keyboard.type(demoPassword());
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/customer\/dashboard/);
  await context.close();
});

const hasVisibleFocus = (page: Page) =>
  page.evaluate(() => {
    const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(document.activeElement!);
    return (outlineStyle !== 'none' && outlineWidth !== '0px') || boxShadow !== 'none';
  });

test('the website sends its security headers, and no page can be put in a frame', async ({ browser, baseURL }) => {
  const { page, context, problems } = await visitor(browser, desktop);
  const response = (await page.goto('/login'))!;
  const headers = response.headers();
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['content-security-policy']).not.toMatch(/unsafe/);
  expect(headers['x-content-type-options']).toBe('nosniff');

  // A script that slips into a page does not run.
  await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.broken = true';
    document.body.append(script);
  });
  expect(await page.evaluate(() => 'broken' in window)).toBe(false);
  expect(problems.join()).toContain('Content Security Policy');

  await page.goto('about:blank');
  await page.setContent(`<iframe src="${baseURL}/login"></iframe>`);
  await expect(page.frameLocator('iframe').getByRole('heading', { name: 'Sign in' })).toHaveCount(0);
  await context.close();
});

test('signing out ends the sign-in for every page', async ({ browser }) => {
  const { page, context, press } = await visitor(browser);
  await page.goto('/login');
  await page.getByLabel('Mobile number or email').fill('customer@example.com');
  await page.getByLabel('Password').fill(demoPassword());
  await press('Sign in');
  await page.waitForURL('**/customer/dashboard');
  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await expect(page).toHaveURL(/\/(login)?$/);
  await page.goto('/customer/requests');
  await expect(page).toHaveURL(/\/login/);
  await context.close();
});
