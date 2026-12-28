import { findEligiblePharmacies } from '../repositories/pharmacy.repository.js';
import * as requests from '../repositories/request.repository.js';
import type { StoredRequest } from '../repositories/request.repository.js';
import { findBusyPharmacies } from '../repositories/reservation.repository.js';
import * as search from '../repositories/search.repository.js';
import { getOrderSettings, getPharmacySearchSettings } from '../repositories/settings.repository.js';
import type { Role } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { openStatuses } from '../types/request.js';
import { isOpenAt } from '../utils/openingHours.js';
import { withTransaction } from '../utils/transaction.js';

/** More pharmacies than one city has within the widest radius. */
const MOST_CANDIDATES = 500;

/** Ends the search. The customer then decides: ask again, choose a pharmacy, or cancel. */
async function stopSearch(tx: Queryable, request: StoredRequest, reason: string): Promise<void> {
  await requests.closeBroadcasts(tx, request.id, 'The search ended');
  await requests.changeStatus(tx, { requestId: request.id, from: request.status, to: 'no_pharmacy_found', actorRole: 'system', actorId: null, reason });
}

/**
 * Asks the next pharmacies: the nearest distance step that has someone new. The first step is tried again after a
 * reservation ended, because a pharmacy may have opened since. When nobody new is left, a pharmacy that only ran out of
 * time gets a second chance. One that said no is not asked again unless the customer starts a new search.
 * The request must already be locked.
 */
async function askNextPharmacies(tx: Queryable, request: StoredRequest): Promise<void> {
  const settings = await getPharmacySearchSettings(tx);
  if ((await search.countAttempts(tx, request.id)) >= settings.maxAttempts) {
    return stopSearch(tx, request, `${settings.maxAttempts} attempts with nearby pharmacies did not lead to an order`);
  }
  const point = { latitude: request.latitude, longitude: request.longitude, district: request.deliveryDistrict };
  const eligible = await findEligiblePharmacies(tx, point, { settings, limit: MOST_CANDIDATES });
  const busy = await findBusyPharmacies(tx, (await getOrderSettings(tx)).maxOpenPerPharmacy);
  const asked = await search.listAsked(tx, request.id);
  const available = eligible.filter(({ id, openingHours }) => isOpenAt(openingHours) && !busy.has(id) && !asked.get(id)?.isOpen);
  const untried = available.filter(({ id }) => !asked.get(id)?.wasTried);
  const secondChance = available.filter(({ id }) => asked.get(id)?.wasTried && !asked.get(id)?.saidNo);

  const reached = request.searchRadiusKm ?? 0;
  const wider = settings.radiiKm.filter((km) => km > reached);
  for (const [pool, steps] of [
    [untried, wider.length ? wider : [settings.maxRadiusKm]],
    [secondChance, settings.radiiKm],
  ] as const) {
    for (const km of steps) {
      const pharmacies = pool.filter(({ distanceMeters }) => distanceMeters <= km * 1000);
      if (!pharmacies.length) continue;
      await search.insertRound(tx, request.id, pharmacies);
      if (request.status !== 'finding_pharmacy') {
        await requests.changeStatus(tx, { requestId: request.id, from: request.status, to: 'finding_pharmacy', actorRole: 'system', actorId: null });
      }
      return search.saveRound(tx, request.id, { radiusKm: Math.max(km, reached), waitMinutes: settings.roundWaitMinutes });
    }
  }
  const area = `within ${settings.maxRadiusKm} km`;
  await stopSearch(tx, request, asked.size ? `No other pharmacy ${area} can take your request now` : `No pharmacy ${area} is open and taking requests now`);
}

/**
 * The customer asks the pharmacies nearby. After a search that found nobody, everyone may be asked again. When the
 * customer comes from a pharmacy that just dropped out, that pharmacy is not asked a second time.
 */
export async function startSearch(tx: Queryable, requestId: number, options = { startFresh: false }): Promise<void> {
  await search.beginSearch(tx, requestId, options);
  await askNextPharmacies(tx, await requests.lockRequest(tx, requestId));
}

/** A reservation ended without an order: the request goes out again, from the nearest distance. */
export async function reopenSearch(
  tx: Queryable,
  request: StoredRequest,
  cause: { actor: { role: Role | 'system'; id: number | null }; reason: string },
): Promise<void> {
  await requests.changeStatus(tx, {
    requestId: request.id,
    from: request.status,
    to: 'finding_pharmacy',
    actorRole: cause.actor.role,
    actorId: cause.actor.id,
    reason: cause.reason,
  });
  await askNextPharmacies(tx, { ...request, status: 'finding_pharmacy', searchRadiusKm: null });
}

/** When the last asked pharmacy has declined there is nothing to wait for. */
export async function continueIfNobodyIsLeft(tx: Queryable, request: StoredRequest): Promise<void> {
  if ((await search.countOpen(tx, request.id)) === 0) await askNextPharmacies(tx, request);
}

/** Goes one step further if the waiting time of this search is over. Safe to call twice at the same moment. */
export async function continueSearch(db: Dependencies['db'], requestId: number): Promise<void> {
  await withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, requestId);
    if (openStatuses.includes(request.status) && (await search.isRoundOver(tx, requestId))) await askNextPharmacies(tx, request);
  });
}
