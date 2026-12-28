import { createInterface } from 'node:readline/promises';
import { randomBytes } from 'node:crypto';
import { ulid } from 'ulid';
import { createPool } from '../config/database.js';
import { env } from '../config/env.js';
import { insertDemoPharmacy, type DemoPharmacy } from './demoPharmacies.js';
import { insertDemoRider } from './demoRiders.js';
import { insertAudit } from '../repositories/audit.repository.js';
import { activateUser, findUserByContact, insertUser, setOnlyRole } from '../repositories/user.repository.js';
import { hashPassword } from '../services/password.service.js';
import { showcasePassword } from '../config/showcase.js';
import type { Role } from '../types/auth.js';
import { normalizeEmail, normalizePhone } from '../utils/contact.js';
import { withTransaction } from '../utils/transaction.js';

const pool = createPool();
const newPassword = () => randomBytes(12).toString('base64url');

/** Creates a confirmed account directly. Returns false if the number or email is already used. */
async function createAccount(
  role: Role,
  person: { fullName: string; phone: string; email: string },
  password: string,
): Promise<boolean> {
  const passwordHash = await hashPassword(password);
  return withTransaction(pool, async (tx) => {
    const taken =
      (await findUserByContact(tx, { channel: 'sms', value: person.phone })) ??
      (await findUserByContact(tx, { channel: 'email', value: person.email }));
    if (taken) return false;
    const id = await insertUser(tx, { publicId: ulid(), ...person, passwordHash });
    await activateUser(tx, id);
    await tx.execute('UPDATE users SET email_verified_at = NOW(3) WHERE id = ?', [id]);
    await setOnlyRole(tx, id, role);
    await insertAudit(tx, { actorId: null, action: 'account.create_by_command', entityType: 'user', entityId: id, after: { role }, ip: 'command' });
    return true;
  });
}

const demoPharmacies: (DemoPharmacy & { phone: string; email: string })[] = [
  {
    name: 'Ameerpet Demo Chemists', locality: 'Ameerpet', pincode: '500016', latitude: 17.4375, longitude: 78.4483,
    medicines: ['1', '2', '3', '4', '5', '8', 'A', 'F', 'P', 'V'], phone: '+919000000002', email: 'pharmacy@example.com',
  },
  {
    name: 'Panjagutta Demo Medicals', locality: 'Panjagutta', pincode: '500082', latitude: 17.4254, longitude: 78.4505,
    medicines: ['1', '3', '4', '5', '6', '7', '9', 'G', 'Q', 'S', 'T', 'W', 'Y'], phone: '+919000000005', email: 'pharmacy2@example.com',
  },
  {
    name: 'Jubilee Demo Pharmacy', locality: 'Jubilee Hills', pincode: '500033', latitude: 17.4326, longitude: 78.4071,
    medicines: ['1', '4', '5', '6', 'B', 'C', 'D', 'K', 'M', 'R', 'X', 'Z'], phone: '+919000000006', email: 'pharmacy3@example.com',
  },
];

async function addDemoPharmacies(): Promise<void> {
  for (const [index, { phone, email, ...pharmacy }] of demoPharmacies.entries()) {
    await createAccount('pharmacy', { fullName: 'Demo Pharmacy', phone, email }, newPassword()); // does nothing if the account exists
    const owner = await findUserByContact(pool, { channel: 'email', value: email });
    if (owner?.roles.includes('pharmacy')) await withTransaction(pool, (tx) => insertDemoPharmacy(tx, owner.id, pharmacy, index + 1));
  }
  console.log('Three demo pharmacies are ready near Banjara Hills, Hyderabad.');
}

async function addDemoRiders(): Promise<void> {
  for (const [index, email] of ['rider@example.com', 'rider2@example.com'].entries()) {
    const user = await findUserByContact(pool, { channel: 'email', value: email });
    if (user?.roles.includes('rider')) await withTransaction(pool, (tx) => insertDemoRider(tx, user.id, index + 1));
  }
  console.log('Two demo riders are ready. They see orders after they go online near a demo pharmacy.');
}

async function createDemoAccounts(): Promise<void> {
  if (env.NODE_ENV === 'production' && !env.DEMO_MODE) throw new Error('Demo accounts need DEMO_MODE=true. They must never exist beside real customers');
  const password = env.SHOWCASE_MODE ? showcasePassword : newPassword();
  const people: [Role, string, string, string][] = [
    ['customer', 'Demo Customer', '+919000000001', 'customer@example.com'],
    ['pharmacy', 'Demo Pharmacy', '+919000000002', 'pharmacy@example.com'],
    // Two more, to try which pharmacy accepts a nearby request first.
    ['pharmacy', 'Demo Pharmacy', '+919000000005', 'pharmacy2@example.com'],
    ['pharmacy', 'Demo Pharmacy', '+919000000006', 'pharmacy3@example.com'],
    ['rider', 'Demo Rider', '+919000000003', 'rider@example.com'],
    // A second one, to try which rider accepts an order first.
    ['rider', 'Second Rider', '+919000000008', 'rider2@example.com'],
    ['admin', 'Demo Admin', '+919000000004', 'admin@example.com'],
    // Nobody may approve a refund that they asked for, so a second administrator is needed.
    ['admin', 'Second Admin', '+919000000007', 'admin2@example.com'],
  ];
  const created: string[] = [];
  for (const [role, fullName, phone, email] of people) {
    if (await createAccount(role, { fullName, phone, email }, password)) created.push(`  ${role.padEnd(9)} ${email}`);
  }
  await addDemoPharmacies();
  await addDemoRiders();
  if (!created.length) {
    console.log('The demo accounts already exist. If you lost the password, choose "Forgot password" on the website.');
    return;
  }
  console.log(`Created these demo accounts:\n${created.join('\n')}\n\nPassword for all of them, shown only now: ${password}`);
  console.log('The admins also need a code, which appears in the API log because texts are simulated.');
}

async function createAdmin(): Promise<void> {
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const fullName = (await prompt.question('Full name: ')).trim();
  const email = normalizeEmail(await prompt.question('Email: '));
  const phone = normalizePhone(await prompt.question('Mobile number: '));
  prompt.close();
  if (fullName.length < 2 || !email || !phone) throw new Error('Enter a name, a valid email and a 10-digit Indian mobile number');
  const password = newPassword();
  if (!(await createAccount('admin', { fullName, phone, email }, password))) throw new Error('That email or mobile number already has an account');
  console.log(`Administrator created. Password, shown only now: ${password}\nChange it after signing in, on the Account page.`);
}

try {
  if (process.argv[2] === 'demo') await createDemoAccounts();
  else if (process.argv[2] === 'admin') await createAdmin();
  else throw new Error('Use: npm run accounts:demo   or   npm run accounts:admin');
} catch (error) {
  console.error(`Failed: ${error instanceof Error ? error.message || (error as { code?: string }).code : String(error)}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
