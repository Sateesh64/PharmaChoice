import { decimalSettings, settingDefinitions, type SettingRule } from '../config/settingsPolicy.js';
import { insertAudit } from '../repositories/audit.repository.js';
import { listSettings, replaceSetting, type Setting } from '../repositories/settings.repository.js';
import type { Client, User } from '../types/auth.js';
import type { Dependencies } from '../types/dependencies.js';
import { AppError, notFound } from '../utils/errors.js';
import { withTransaction } from '../utils/transaction.js';

const settingView = ({ updatedAt, updatedBy, ...setting }: Setting) => {
  const definition = settingDefinitions.get(setting.key);
  return definition && { ...setting, ...definition, updatedAt: updatedAt.toISOString(), ...(updatedBy ? { updatedBy } : {}) };
};

/** In the order of config/settingsPolicy.ts. A key that is in the table but not in the code has no effect and is not shown. */
export async function list({ db }: Dependencies) {
  const stored = new Map((await listSettings(db)).map((setting) => [setting.key, setting]));
  return [...settingDefinitions.keys()].flatMap((key) => {
    const setting = stored.get(key);
    return setting ? [settingView(setting)!] : [];
  });
}

/** Returns what is wrong with a value, in words for the person who typed it. */
export function problemWith(key: string, rule: SettingRule, value: unknown): string | undefined {
  switch (rule.kind) {
    case 'boolean':
      return typeof value === 'boolean' ? undefined : 'Choose yes or no';
    case 'choice':
      return typeof value === 'string' && Object.hasOwn(rule.choices, value) ? undefined : 'Choose one of the options';
    case 'number': {
      if (typeof value !== 'number' || value < rule.min || value > rule.max) return `Enter a number from ${rule.min} to ${rule.max}`;
      const fits = decimalSettings.includes(key) ? Math.abs(value * 100 - Math.round(value * 100)) < 1e-6 : Number.isInteger(value);
      return fits ? undefined : decimalSettings.includes(key) ? 'Use at most two decimals' : 'Enter a whole number';
    }
    case 'distances': {
      const isList = Array.isArray(value) && value.length >= 1 && value.length <= 5 && value.every((km) => typeof km === 'number' && km > 0 && km <= rule.max);
      if (!isList) return `Enter 1 to 5 distances of up to ${rule.max} km`;
      return (value as number[]).every((km, index) => index === 0 || km > (value as number[])[index - 1]!) ? undefined : 'Each distance must be larger than the one before';
    }
  }
}

/** Takes effect at once for every later step. Times that already run, such as an open quotation, do not change. */
export async function change({ db }: Dependencies, admin: User, key: string, input: { value: unknown; reason: string }, client: Client) {
  const definition = settingDefinitions.get(key);
  if (!definition) throw notFound('This setting was not found');
  const problem = problemWith(key, definition.rule, input.value);
  if (problem) throw new AppError(422, 'VALUE_NOT_ALLOWED', problem, [{ field: 'value', message: problem }]);
  await withTransaction(db, async (tx) => {
    const replaced = await replaceSetting(tx, key, input.value, admin.id);
    if (!replaced) throw notFound('This setting is not in the database. Run npm run db:seed');
    await insertAudit(tx, {
      actorId: admin.id,
      action: 'setting.change',
      entityType: 'setting',
      entityId: 0, // settings have a name instead of a number
      before: { key, value: replaced.before },
      after: { key, value: input.value, reason: input.reason },
      ip: client.ip,
    });
  });
  return settingView((await listSettings(db)).find((setting) => setting.key === key)!)!;
}
