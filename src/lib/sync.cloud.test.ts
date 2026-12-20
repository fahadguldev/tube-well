/**
 * End-to-end sync tests: the real sync engine against a pretend cloud that behaves like the
 * Supabase tables (server time stamped on every save, rows ordered by that time, paging).
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TubeWellDB, _setDb, db, ensureSeed } from './db';
import { addCustomer, addPayment, addManualSession, updateCustomer } from './actions';
import { _setClient, _syncBusy, getSyncStatus, syncNow } from './sync';
import { balanceOf } from './billing';

// ---------- pretend cloud ----------
class FakeCloud {
  rows: Record<string, Map<string, any>> = { customers: new Map(), sessions: new Map(), payments: new Map(), rates: new Map() };
  /** Rows saved but not yet visible (a slow save from another phone). */
  hidden = new Set<string>();
  reject: (table: string, row: any) => boolean = () => false;
  private tick = 0;
  ts(offsetMs = 0) {
    this.tick++;
    const ms = Date.UTC(2026, 11, 20, 10, 0, 0) + this.tick * 10 + offsetMs;
    return new Date(ms).toISOString().replace('Z', '000+00:00');
  }
  save(table: string, row: any, ts = this.ts()) {
    this.rows[table].set(row.id, { ...row, server_updated_at: ts });
  }
  client(): any {
    const cloud = this;
    return {
      auth: { getSession: async () => ({ data: { session: { user: { email: 'owner@example.com' } } } }) },
      from(table: string) {
        return {
          async upsert(list: any[]) {
            if (list.some((r) => cloud.reject(table, r))) return { error: { message: 'rejected' } };
            for (const r of list) cloud.save(table, r);
            return { error: null };
          },
          select() {
            let filter: (r: any) => boolean = () => true;
            let limit = Infinity;
            const q: any = {
              gt(col: string, v: string) {
                filter = (r) => r[col] > v;
                return q;
              },
              or(expr: string) {
                const m = /server_updated_at\.gt\."([^"]+)",and\(server_updated_at\.eq\."([^"]+)",id\.gt\.([^)]+)\)/.exec(expr)!;
                filter = (r) => r.server_updated_at > m[1] || (r.server_updated_at === m[2] && r.id > m[3]);
                return q;
              },
              order: () => q,
              limit(n: number) {
                limit = n;
                return q;
              },
              then(resolve: (v: any) => void) {
                const data = [...cloud.rows[table].values()]
                  .filter((r) => !cloud.hidden.has(r.id) && filter(r))
                  .sort((a, b) => (a.server_updated_at < b.server_updated_at ? -1 : a.server_updated_at > b.server_updated_at ? 1 : a.id < b.id ? -1 : 1))
                  .slice(0, limit);
                resolve({ data, error: null });
              },
            };
            return q;
          },
        };
      },
    };
  }
}

// ---------- pretend phones ----------
interface Phone {
  db: TubeWellDB;
  storage: Map<string, string>;
}
let current: Map<string, string> = new Map();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => current.get(k) ?? null,
  setItem: (k: string, v: string) => void current.set(k, String(v)),
  removeItem: (k: string) => void current.delete(k),
});
vi.stubGlobal('navigator', { onLine: true });

async function newPhone(): Promise<Phone> {
  const p = { db: new TubeWellDB(`phone-${Math.random()}`), storage: new Map<string, string>() };
  use(p);
  await ensureSeed();
  return p;
}
function use(p: Phone) {
  _setDb(p.db);
  current = p.storage;
}
/** Run sync on this phone until it has nothing left to do. */
async function sync(p: Phone) {
  use(p);
  await syncNow();
  while (_syncBusy()) await new Promise((r) => setTimeout(r, 5));
}
const live = async (t: 'customers' | 'sessions' | 'payments' | 'rates') => (await db.table(t).toArray()).filter((r: any) => !r.deleted);
const pending = async () => {
  let n = 0;
  for (const t of ['customers', 'sessions', 'payments', 'rates']) n += await db.table(t).where('synced').equals(0).count();
  return n;
};

let cloud: FakeCloud;
beforeEach(() => {
  cloud = new FakeCloud();
  _setClient(cloud.client());
});
afterEach(() => _setClient(null));

describe('cloud sync', () => {
  it('a new phone gets back every record and the same balances', async () => {
    const dad = await newPhone();
    const ali = await addCustomer('Ahmed Ali', '03001234567');
    const bilal = await addCustomer('Bilal', '');
    const t0 = Date.UTC(2026, 11, 1, 8);
    await addManualSession(ali, t0, t0 + 65 * 60_000, 500, '');
    await addManualSession(bilal, t0 + 3 * 3600_000, t0 + 5 * 3600_000, 500, '');
    await addPayment(ali, 300, t0, '');
    await sync(dad);
    expect(await pending()).toBe(0);
    expect(getSyncStatus().state).toBe('synced');

    // Phone lost: a brand-new phone signs in.
    const fresh = await newPhone();
    await sync(fresh);
    expect((await live('customers')).map((c: any) => c.name).sort()).toEqual(['Ahmed Ali', 'Bilal']);
    const b = balanceOf(await live('sessions'), await live('payments'));
    expect(b).toEqual({ billed: 542 + 1000, paid: 300, due: 1242, minutes: 185 });
    expect(await live('rates')).toHaveLength(1); // only one starting price, not a duplicate
  });

  it('does not miss a record whose save finished late', async () => {
    const a = await newPhone();
    const b = await newPhone();
    use(a);
    await addCustomer('Early', '');
    await sync(a);
    await sync(b);

    // Another phone's save got its time stamp, but became visible only after b already looked.
    cloud.save('customers', { id: 'late-row', name: 'Late', phone: '', last_active_at: 0, created_at_ms: 1, updated_at_ms: 1, deleted: false }, cloud.ts(-60_000));
    cloud.hidden.add('late-row');
    use(a);
    await addCustomer('After', '');
    await sync(a);
    await sync(b);
    cloud.hidden.delete('late-row');
    await sync(b);
    expect((await live('customers')).map((c: any) => c.name).sort()).toEqual(['After', 'Early', 'Late']);
  });

  it('pages through more than 1000 records with the same save time', async () => {
    const ts = cloud.ts();
    for (let i = 0; i < 1500; i++) {
      const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
      cloud.save('payments', { id, customer_id: 'c', amount: 1, date: 1, note: '', edited: false, created_at_ms: 1, updated_at_ms: 1, deleted: false }, ts);
    }
    const p = await newPhone();
    await sync(p);
    expect(await live('payments')).toHaveLength(1500);
  });

  it('an older edit from an offline phone does not win over a newer one', async () => {
    const a = await newPhone();
    const id = await addCustomer('Ahmad', '');
    await sync(a);
    const b = await newPhone();
    await sync(b);

    use(a);
    await updateCustomer(id, 'Ahmad (old edit)', ''); // made first, but uploaded last
    await new Promise((r) => setTimeout(r, 5));
    use(b);
    await updateCustomer(id, 'Ahmad Khan', '');
    await sync(b);
    await sync(a); // a uploads its older edit over the cloud copy
    await sync(b); // b notices the cloud is older and uploads its newer edit again
    await sync(a);

    use(a);
    expect((await db.customers.get(id))?.name).toBe('Ahmad Khan');
    use(b);
    expect((await db.customers.get(id))?.name).toBe('Ahmad Khan');
    expect(cloud.rows.customers.get(id).name).toBe('Ahmad Khan');
  });

  it('one record the cloud refuses does not stop the others, and stays waiting', async () => {
    const p = await newPhone();
    await addCustomer('Good 1', '');
    await addCustomer('BAD', '');
    await addCustomer('Good 2', '');
    cloud.reject = (t, r) => t === 'customers' && r.name === 'BAD';
    await sync(p);
    expect([...cloud.rows.customers.values()].map((r) => r.name).sort()).toEqual(['Good 1', 'Good 2']);
    expect(await pending()).toBe(1);
    expect(getSyncStatus().state).toBe('error');

    cloud.reject = () => false;
    await sync(p);
    expect(await pending()).toBe(0);
    expect(getSyncStatus().state).toBe('synced');
  });

  it('keeps everything on the phone while the cloud is down', async () => {
    const p = await newPhone();
    await addCustomer('Ahmed', '');
    cloud.reject = () => true;
    await sync(p);
    expect(await pending()).toBeGreaterThan(0);
    expect(await live('customers')).toHaveLength(1);
    cloud.reject = () => false;
    await sync(p);
    expect(await pending()).toBe(0);
  });

  it('practice mode never uploads', async () => {
    const p = await newPhone();
    current.set('tw.testMode', '1');
    await addCustomer('Practice person', '');
    await sync(p);
    expect(cloud.rows.customers.size).toBe(0);
    expect(getSyncStatus().state).toBe('off');
  });
});
