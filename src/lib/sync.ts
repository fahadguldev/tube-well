import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { db, DB_NAME } from './db';
import { onLocalChange } from './actions';
import { settings } from './settings';
import type { TableName } from './types';

/**
 * Local-first sync.
 * - Every record lives in IndexedDB first; the app never waits for the network.
 * - Records with synced=0 are the "outbox". They are uploaded when online.
 * - Remote changes are pulled using a server-side timestamp cursor.
 * - Conflicts: the record with the newest updatedAt wins.
 */

const TABLES: TableName[] = ['customers', 'rates', 'sessions', 'payments'];

// Column mapping local (camelCase) <-> cloud (snake_case).
const COLS: Record<TableName, [string, string][]> = {
  customers: [['name', 'name'], ['phone', 'phone'], ['lastActiveAt', 'last_active_at']],
  sessions: [
    ['customerId', 'customer_id'], ['startAt', 'start_at'], ['endAt', 'end_at'], ['running', 'running'],
    ['rate', 'rate'], ['minutes', 'minutes'], ['amount', 'amount'], ['note', 'note'], ['edited', 'edited'],
  ],
  payments: [['customerId', 'customer_id'], ['amount', 'amount'], ['date', 'date'], ['note', 'note'], ['edited', 'edited']],
  rates: [['rate', 'rate'], ['fromAt', 'from_at']],
};
const BOOL_COLS = new Set(['running', 'edited']);
const TEXT_COLS = new Set(['name', 'phone', 'note', 'customerId']);

function toRemote(table: TableName, r: any) {
  const out: any = { id: r.id, created_at_ms: r.createdAt, updated_at_ms: r.updatedAt, deleted: !!r.deleted };
  for (const [l, c] of COLS[table]) out[c] = BOOL_COLS.has(l) ? !!r[l] : r[l];
  return out;
}

function toLocal(table: TableName, r: any) {
  const out: any = {
    id: r.id,
    createdAt: Number(r.created_at_ms),
    updatedAt: Number(r.updated_at_ms),
    deleted: r.deleted ? 1 : 0,
    synced: 1,
  };
  for (const [l, c] of COLS[table]) {
    const v = r[c];
    if (BOOL_COLS.has(l)) out[l] = v ? 1 : 0;
    else if (TEXT_COLS.has(l)) out[l] = v ?? '';
    else out[l] = v === null || v === undefined ? null : Number(v);
  }
  return out;
}

export type SyncState = 'off' | 'signed-out' | 'offline' | 'syncing' | 'synced' | 'pending' | 'error';

interface Status {
  state: SyncState;
  pending: number;
  lastSyncedAt: number | null;
  email: string | null;
  error: string | null;
}

let status: Status = { state: 'off', pending: 0, lastSyncedAt: null, email: null, error: null };
const statusListeners = new Set<(s: Status) => void>();
function setStatus(patch: Partial<Status>) {
  status = { ...status, ...patch };
  statusListeners.forEach((fn) => fn(status));
}
export function getSyncStatus() {
  return status;
}
export function subscribeSync(fn: (s: Status) => void) {
  statusListeners.add(fn);
  return () => {
    statusListeners.delete(fn);
  };
}

let client: SupabaseClient | null = null;
export function getClient(): SupabaseClient | null {
  if (client) return client;
  const url = settings.supabaseUrl;
  const key = settings.supabaseKey;
  if (!url || !key) return null;
  try {
    client = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });
  } catch {
    client = null;
  }
  return client;
}
export function resetClient() {
  client = null;
}

async function countPending(): Promise<number> {
  let n = 0;
  for (const t of TABLES) n += await db.table(t).where('synced').equals(0).count();
  return n;
}

let running = false;
let again = false;

/** Returns true if a duplicate starting price was removed (so another sync should push that removal). */
export async function dedupeStartingPrice(): Promise<boolean> {
  const starts = (await db.rates.toArray()).filter((r) => !r.deleted && r.fromAt === 0);
  if (starts.length < 2) return false;
  starts.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  const now = Date.now();
  await db.rates.bulkPut(starts.slice(1).map((r) => ({ ...r, deleted: 1 as const, synced: 0 as const, updatedAt: now })));
  return true;
}

export async function syncNow(): Promise<void> {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    const pending = await countPending();
    setStatus({ pending });
    const sb = getClient();
    if (!sb) return setStatus({ state: 'off' });
    const { data: sess } = await sb.auth.getSession();
    if (!sess.session) return setStatus({ state: 'signed-out', email: null });
    setStatus({ email: sess.session.user.email ?? null });
    if (!navigator.onLine) return setStatus({ state: pending ? 'offline' : 'synced' });

    setStatus({ state: 'syncing', error: null });

    // 1) Push the outbox.
    for (const t of TABLES) {
      const rows = await db.table(t).where('synced').equals(0).toArray();
      for (let i = 0; i < rows.length; i += 200) {
        const chunk = rows.slice(i, i + 200);
        const { error } = await sb.from(t).upsert(chunk.map((r) => toRemote(t, r)));
        if (error) throw error;
        // Mark synced only if nothing changed locally while uploading.
        await db.transaction('rw', db.table(t), async () => {
          for (const r of chunk) {
            const cur = await db.table(t).get(r.id);
            if (cur && cur.updatedAt === r.updatedAt) await db.table(t).update(r.id, { synced: 1 });
          }
        });
      }
    }

    // 2) Pull remote changes since the cursor.
    let cursor = settings.getCursor(DB_NAME);
    for (const t of TABLES) {
      let from = 0;
      for (;;) {
        const { data, error } = await sb
          .from(t)
          .select('*')
          .gt('server_updated_at', cursor)
          .order('server_updated_at', { ascending: true })
          .range(from, from + 999);
        if (error) throw error;
        if (!data?.length) break;
        await db.transaction('rw', db.table(t), async () => {
          for (const r of data) {
            const incoming = toLocal(t, r);
            const cur = await db.table(t).get(incoming.id);
            if (!cur || (cur.synced === 1 && incoming.updatedAt >= cur.updatedAt) || incoming.updatedAt > cur.updatedAt) {
              await db.table(t).put(incoming);
            }
          }
        });
        if (data.length < 1000) break;
        from += 1000;
      }
    }
    // New cursor = latest server time across tables (queried separately so it is never ahead of data we saw).
    let maxTs = cursor;
    for (const t of TABLES) {
      const { data } = await sb.from(t).select('server_updated_at').order('server_updated_at', { ascending: false }).limit(1);
      const ts = data?.[0]?.server_updated_at;
      if (ts && ts > maxTs) maxTs = ts;
    }
    settings.setCursor(DB_NAME, maxTs);

    // 3) Each phone makes its own starting price on first run. After the first sign-in the cloud copy
    //    arrives too, so keep only the oldest starting price and remove the extra (the removal syncs as well).
    if (await dedupeStartingPrice()) again = true;

    const left = await countPending();
    setStatus({ state: left ? 'pending' : 'synced', pending: left, lastSyncedAt: Date.now() });
  } catch (e: any) {
    setStatus({ state: navigator.onLine ? 'error' : 'offline', error: e?.message ?? String(e), pending: await countPending() });
  } finally {
    running = false;
    if (again) {
      again = false;
      void syncNow();
    }
  }
}

let timer: ReturnType<typeof setTimeout> | null = null;
function scheduleSync(delay = 1500) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), delay);
}

export function startSyncEngine() {
  onLocalChange(() => {
    void countPending().then((pending) => setStatus({ pending, state: status.state === 'synced' ? 'pending' : status.state }));
    scheduleSync();
  });
  window.addEventListener('online', () => scheduleSync(500));
  window.addEventListener('offline', () => setStatus({ state: 'offline' }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') scheduleSync(500);
  });
  setInterval(() => void syncNow(), 60_000);
  void syncNow();
}

// ---------- Account ----------

export async function signIn(email: string, password: string) {
  const sb = getClient();
  if (!sb) throw new Error('Cloud is not set up');
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  await syncNow();
}

/**
 * Creates the cloud account. Returns 'confirm' when the cloud asks for email confirmation first:
 * the link in that email opens this app (emailRedirectTo) and signs the user in automatically.
 */
export async function signUp(email: string, password: string): Promise<'ok' | 'confirm'> {
  const sb = getClient();
  if (!sb) throw new Error('Cloud is not set up');
  const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin } });
  if (error) throw error;
  if (!data.session) return 'confirm';
  await syncNow();
  return 'ok';
}

export async function signOut() {
  const sb = getClient();
  if (sb) await sb.auth.signOut();
  setStatus({ state: 'signed-out', email: null });
}
