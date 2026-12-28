import type { Queryable } from '../types/dependencies.js';

const withEvents = new WeakSet<object>();
let listener: () => void = () => undefined;

/** Called once at start-up with what should happen when new events are visible to everyone. */
export const onEventsSaved = (work: () => void): void => {
  listener = work;
};

/** Notes that this connection saved an event. Outside a transaction it is already final. */
export function eventSaved(db: Queryable): void {
  if ('getConnection' in db) listener();
  else withEvents.add(db);
}

/** Called by withTransaction. After a rollback there is nothing to tell. */
export function transactionEnded(connection: Queryable, outcome: 'committed' | 'rolled back'): void {
  if (withEvents.delete(connection) && outcome === 'committed') listener();
}
