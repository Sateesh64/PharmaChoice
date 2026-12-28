import 'dotenv/config';

// Runs before each test file, and before the app reads its settings.
const testDatabase = process.env.TEST_DB_NAME ?? 'pharmachoice_test';
if (!testDatabase.endsWith('_test')) throw new Error('TEST_DB_NAME must end in _test, because tests empty that database');

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.DB_NAME = testDatabase;
process.env.DB_HOST ??= '127.0.0.1';
process.env.DB_USER ??= 'pharmachoice';
process.env.DB_PASSWORD ??= 'not-set';
process.env.CORS_ORIGINS = 'http://localhost:5173';
// Redis database 15 is for tests only, because they empty it.
const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
redisUrl.pathname = '/15';
process.env.REDIS_URL = redisUrl.href;
process.env.JWT_SECRET = 'jwt-secret-used-only-by-automated-tests';
process.env.OTP_SECRET = 'otp-secret-used-only-by-automated-tests';
process.env.BCRYPT_COST = '4';
process.env.DATA_ENCRYPTION_KEY = 'ab'.repeat(32); // used only by automated tests
process.env.QR_SECRETS = `1:${'q'.repeat(40)},2:${'r'.repeat(40)}`; // used only by automated tests
process.env.PAYMENT_PROVIDER = 'mock';
process.env.EMAIL_PROVIDER = 'mock';
process.env.PUSH_PROVIDER = 'mock';
