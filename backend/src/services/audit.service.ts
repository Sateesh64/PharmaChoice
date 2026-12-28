import { searchAudit } from '../repositories/audit.repository.js';
import type { Dependencies } from '../types/dependencies.js';
import { visibleIp } from './showcase.service.js';

/** Who did what. The log is only added to: no part of the API can change or delete a record. */
export async function list(
  { db }: Dependencies,
  { cursor, limit, ...search }: { actorId?: string | undefined; entity?: string | undefined; from?: string | undefined; to?: string | undefined; cursor?: number | undefined; limit: number },
) {
  const found = await searchAudit(db, { ...search, before: cursor, limit: limit + 1 });
  return {
    items: found.slice(0, limit).map(({ id, at, actorName, ip, ...record }) => ({
      id: String(id),
      actorName: actorName ?? 'PharmaChoice',
      ...Object.fromEntries(Object.entries({ ...record, ip: visibleIp(ip) }).filter(([, value]) => value !== null)),
      at: at.toISOString(),
    })),
    nextCursor: found.length > limit ? String(found[limit - 1]!.id) : null,
  };
}
