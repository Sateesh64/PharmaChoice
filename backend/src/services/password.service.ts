import bcrypt from 'bcrypt';
import { env } from '../config/env.js';

/** Compared when an account does not exist, so the reply takes as long as it does for a real account. */
const decoyHash = bcrypt.hash('no account has this password', env.BCRYPT_COST);

export const hashPassword = (password: string) => bcrypt.hash(password, env.BCRYPT_COST);

export async function passwordMatches(password: string, hash: string | null | undefined): Promise<boolean> {
  const matches = await bcrypt.compare(password, hash ?? (await decoyHash));
  return matches && Boolean(hash);
}
