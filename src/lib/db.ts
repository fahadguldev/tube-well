import Dexie, { type Table } from 'dexie';
import type { Customer, Payment, Rate, Session } from './types';
import { settings } from './settings';

/**
 * Random id. crypto.randomUUID only exists on secure pages (HTTPS or localhost), so on a
 * plain-HTTP address (e.g. testing from a phone on Wi-Fi) build a v4 UUID from getRandomValues.
 */
export function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export class TubeWellDB extends Dexie {
  customers!: Table<Customer, string>;
  sessions!: Table<Session, string>;
  payments!: Table<Payment, string>;
  rates!: Table<Rate, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      customers: 'id, name, lastActiveAt, synced, deleted',
      sessions: 'id, customerId, startAt, running, synced, deleted',
      payments: 'id, customerId, date, synced, deleted',
      rates: 'id, fromAt, synced, deleted',
    });
  }
}

export const DB_NAME = settings.testMode ? 'tubewell-test' : 'tubewell';

export let db = new TubeWellDB(DB_NAME);

/** Only used by tests to point the app at a fresh database. */
export function _setDb(next: TubeWellDB) {
  db = next;
}

export const DEFAULT_RATE = 500;

/** First run: make sure there is a price per hour. */
export async function ensureSeed() {
  const count = await db.rates.where('deleted').equals(0).count();
  if (count === 0) {
    const now = Date.now();
    await db.rates.add({
      id: uuid(),
      rate: DEFAULT_RATE,
      fromAt: 0,
      createdAt: now,
      updatedAt: now,
      deleted: 0,
      synced: 0,
    });
  }
}

/** Ask Android/Chrome not to clear our data when the phone is low on space. */
export async function requestPersistentStorage() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    /* not supported */
  }
}
