import { inspect } from './inspect';
import { atHome, atPharmacy, expect, test } from './people';

test.describe.configure({ mode: 'serial' });

let order = '';
let rightCode = '';

/** Shows a picture to the camera of the page. */
async function holdUp(page: import('@playwright/test').Page, picture: string) {
  await page.evaluate(async (source) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 720;
    const draw = () => canvas.getContext('2d')!.drawImage(image, 0, 0, 720, 720);
    draw();
    setInterval(draw, 100); // a camera sends new pictures all the time
    navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(10);
  }, picture);
}

test('a rider goes online', async ({ people: { rider } }) => {
  await rider.press('Go online');
  await expect(rider.page.getByRole('heading', { name: 'You are online' })).toBeVisible();
  await expect(rider.page.getByText(/Your position was sent at/)).toBeVisible();
});

test('a customer asks the pharmacies nearby', async ({ people: { customer } }) => {
  const { page, press } = customer;
  await page.goto('/customer/medicines?q=demofen');
  await press('Add Demofen 500 mg');
  await page.getByRole('link', { name: /^List/ }).click();
  await press('Add an address');
  await press('Use my current location');
  await expect(page.getByText('Place saved')).toBeVisible();
  await page.getByLabel('House number').fill('8-2-120, Road 12');
  await page.getByLabel('PIN code').fill('500034');
  await page.getByLabel(/District/).selectOption('Hyderabad');
  await press('Save address');
  await press('Send request');
  order = (await page.getByRole('heading', { name: /^PC/ }).textContent())!;
});

test('the first pharmacy holds the request and sends a quotation', async ({ people: { pharmacy, customer } }) => {
  const { page, press } = pharmacy;
  await page.goto('/pharmacy/requests');
  await page.getByRole('link', { name: new RegExp(order) }).click();
  await press('Accept and check it');
  await expect(customer.page.getByText(/A pharmacy accepted|The pharmacy is checking/).first()).toBeVisible(); // without loading the page again
  await press('Save and see the total');
  await press('Send to the customer');
  await expect(customer.page.getByRole('button', { name: /^Accept/ })).toBeVisible();
});

test('the customer accepts and pays, first without success', async ({ people: { customer } }) => {
  const { page } = customer;
  await page.getByRole('button', { name: /^Accept/ }).click();
  for (const outcome of ['failure', 'success']) {
    await page.getByRole('button', { name: /^(Pay|Try)/ }).click();
    await expect(page.getByRole('heading', { name: 'Simulated payment page' })).toBeVisible();
    await page.locator(`button[value=${outcome}]`).click();
    await page.waitForURL(/\/customer\/payments\//);
    if (outcome === 'failure') await expect(page.getByText(/did not|failed/i).first()).toBeVisible();
  }
  await expect(page.getByText(/We received your payment/)).toBeVisible();
  await page.getByRole('link', { name: 'Open the order' }).click();
});

test('the rider scans the code and collects the package', async ({ people: { pharmacy, rider, customer } }) => {
  await rider.press(`Accept ${order}`);
  await rider.press('Start riding');
  await rider.context.setGeolocation(atPharmacy);
  await rider.press('I am at the pharmacy');
  for (const button of ['Start preparing', 'Make the bill', 'Packed and ready']) await pharmacy.press(button);

  const counter = await pharmacy.context.newPage();
  await counter.goto('/pharmacy/rider-code');
  const code = (await counter.getByAltText('Code for riders').getAttribute('src'))!;
  await counter.close();
  await holdUp(rider.page, code);
  await rider.press('Scan the code');
  await expect(rider.page.getByText('The code is right.')).toBeVisible();

  await pharmacy.page.getByRole('button', { name: /^I gave the package/ }).click();
  await rider.press('I have the package');
  await expect(customer.page.getByRole('heading', { name: 'Your delivery code' })).toBeVisible();
  // These pages exist only while an order is on its way.
  expect([...(await inspect(rider.page, 'the delivery')), ...(await inspect(customer.page, 'the order on its way')), ...(await inspect(pharmacy.page, 'the order at the pharmacy'))]).toEqual([]);
  rightCode = (await customer.page.getByText(/^\s*\d{6}\s*$/).first().textContent())!.trim();
});

test('the package is handed over only with the code of the customer', async ({ people: { rider, customer, pharmacy, admin } }) => {
  await rider.press('Start riding');
  await rider.context.setGeolocation(atHome);
  await rider.page.getByLabel('Delivery code').fill(rightCode === '000000' ? '111111' : '000000');
  await rider.press('Confirm the delivery');
  await expect(rider.page.getByRole('alert')).toContainText(/code/i);
  await rider.page.getByLabel('Delivery code').fill(rightCode);
  await rider.press('Confirm the delivery');
  await expect(rider.page.getByText(/You earned/)).toBeVisible();
  await expect(customer.page.getByText('How was it?')).toBeVisible();
  await expect(pharmacy.page.getByText('Delivered', { exact: true })).toBeVisible();
  await admin.page.goto('/admin/orders');
  await expect(admin.page.getByText(order).first()).toBeVisible();
});

for (const role of ['customer', 'pharmacy', 'rider'] as const) {
  test(`the ${role} complains, and an administrator answers`, async ({ people }) => {
    const { admin, [role]: person } = people;
    const { page, press } = person;
    await page.goto(`/${role}/help`);
    await press('Tell us what is wrong');
    if (role === 'customer') expect(await inspect(page, 'the complaint form')).toEqual([]);
    await page.getByLabel('What is it about?').selectOption({ index: 1 });
    await page.getByLabel('In a few words').fill(`Question of the ${role}`);
    await page.getByLabel('What happened?').fill('The first strip was open when it arrived.');
    await page.getByRole('dialog').locator('button[type=submit]').click();
    await expect(page.getByRole('heading', { name: `Question of the ${role}` })).toBeVisible();

    await admin.page.goto('/admin/complaints');
    await admin.page.getByRole('link', { name: new RegExp(`Question of the ${role}`) }).click();
    await admin.page.getByLabel('Your message').fill('We are sorry, and look into it.');
    await admin.press('Send');
    await expect(page.getByText('We are sorry, and look into it.')).toBeVisible(); // without loading the page again
  });
}

test('no page reported an error', ({ people }) => {
  expect(Object.values(people).flatMap(({ problems }) => problems)).toEqual([]);
});
