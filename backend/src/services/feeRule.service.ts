import { listServiceAreas } from '../repositories/area.repository.js';
import { insertAudit } from '../repositories/audit.repository.js';
import { findBusiness } from '../repositories/business.repository.js';
import * as finance from '../repositories/finance.repository.js';
import type { CommissionRule, DeliveryFeeRule } from '../repositories/finance.repository.js';
import type { Client, User } from '../types/auth.js';
import type { Dependencies } from '../types/dependencies.js';
import { AppError, notFound } from '../utils/errors.js';
import { withTransaction } from '../utils/transaction.js';

/** The first rule of a list that has started is the one in force, because the lists are sorted newest first. */
const inForce = <T extends { effectiveFrom: Date }>(rules: T[]) => rules.find(({ effectiveFrom }) => effectiveFrom <= new Date());

const feeView = (rule: DeliveryFeeRule, all: DeliveryFeeRule[]) => ({
  ...rule,
  includedKm: Number(rule.includedKm),
  serviceTaxPercent: Number(rule.serviceTaxPercent),
  riderSharePercent: Number(rule.riderSharePercent),
  effectiveFrom: rule.effectiveFrom.toISOString(),
  isInForce: inForce(all.filter(({ areaName }) => areaName === rule.areaName)) === rule,
});
const commissionView = (rule: CommissionRule, all: CommissionRule[]) => ({
  id: rule.id,
  ...(rule.pharmacyId ? { pharmacyId: rule.pharmacyId, pharmacyName: rule.pharmacyName } : {}),
  commissionPercent: Number(rule.commissionPercent),
  commissionTaxPercent: Number(rule.commissionTaxPercent),
  effectiveFrom: rule.effectiveFrom.toISOString(),
  isInForce: inForce(all.filter(({ pharmacyId }) => pharmacyId === rule.pharmacyId)) === rule,
});

export async function listFeeRules({ db }: Dependencies) {
  const all = await finance.listFeeRules(db);
  return all.map((rule) => feeView(rule, all));
}
export async function listCommissionRules({ db }: Dependencies) {
  const all = await finance.listCommissionRules(db);
  return all.map((rule) => commissionView(rule, all));
}

/** Rules are only added, never edited, so that every old order can still be explained. They cannot start in the past. */
const notInThePast = (effectiveFrom: Date) => {
  const message = 'Choose now or a later time';
  if (effectiveFrom.getTime() < Date.now() - 60_000) throw new AppError(422, 'STARTS_IN_THE_PAST', message, [{ field: 'effectiveFrom', message }]);
};
const sameStart = (error: { code?: string }) => {
  if (error.code !== 'ER_DUP_ENTRY') throw error;
  throw new AppError(409, 'RULE_EXISTS', 'Another rule already starts at this time');
};

type FeeInput = Omit<DeliveryFeeRule, 'id' | 'areaName'>;

export async function addFeeRule(dependencies: Dependencies, admin: User, input: FeeInput & { areaName: string | null }, client: Client) {
  const { db } = dependencies;
  notInThePast(input.effectiveFrom);
  const areas = await listServiceAreas(db);
  const area = input.areaName ? areas.find(({ name }) => name === input.areaName) : areas.length === 1 ? areas[0] : undefined;
  if (!area) throw notFound('Choose the service area');
  const id = await withTransaction(db, async (tx) => {
    const ruleId = await finance.insertFeeRule(tx, { ...input, serviceAreaId: area.id, adminId: admin.id });
    await insertAudit(tx, { actorId: admin.id, action: 'delivery_fee_rule.add', entityType: 'delivery_fee_rule', entityId: ruleId, after: { ...input }, ip: client.ip });
    return ruleId;
  }).catch(sameStart);
  return (await listFeeRules(dependencies)).find((rule) => rule.id === id);
}

export async function addCommissionRule(
  dependencies: Dependencies,
  admin: User,
  input: { pharmacyId: string | null; commissionPercent: string; commissionTaxPercent: string; effectiveFrom: Date },
  client: Client,
) {
  const { db } = dependencies;
  notInThePast(input.effectiveFrom);
  const pharmacy = input.pharmacyId ? await findBusiness(db, input.pharmacyId) : undefined;
  if (input.pharmacyId && !pharmacy) throw notFound('This pharmacy was not found');
  const id = await withTransaction(db, async (tx) => {
    const ruleId = await finance.insertCommissionRule(tx, { ...input, pharmacyId: pharmacy?.id ?? null, adminId: admin.id });
    await insertAudit(tx, { actorId: admin.id, action: 'commission_rule.add', entityType: 'commission_rule', entityId: ruleId, after: { ...input }, ip: client.ip });
    return ruleId;
  }).catch(sameStart);
  return (await listCommissionRules(dependencies)).find((rule) => rule.id === id);
}
