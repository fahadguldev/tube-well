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
/** Only used by tests to plug in a pretend cloud. */
export function _setClient(c: SupabaseClient | null) {
  client = c;
}

async function countPending(): Promise<number> {
  let n = 0;
  for (const t of TABLES) n += await db.table(t).where('synced').equals(0).count();
  return n;
}

let running = false;
let again = false;
/** Quick extra rounds in a row (capped, so a stuck record can never loop forever). */
let followUps = 0;
/** Only used by tests: true while a sync round is running or queued. */
export const _syncBusy = () => running || again;

/** Returns true if a duplicate starting price was removed (so another sync should push that removal). */
export async function dedupeStartingPrice(): Promise<boolean> {
  const starts = (await db.rates.toArray()).filter((r) => !r.deleted && r.fromAt === 0);
  if (starts.length < 2) return false;
  starts.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  const now = Date.now();
  await db.rates.bulkPut(starts.slice(1).map((r) => ({ ...r, deleted: 1 as const, synced: 0 as const, updatedAt: now })));
  return true;
}

const EPOCH = '1970-01-01T00:00:00Z';
/**
 * Re-read this much of the recent past on every pull. A row gets its server time when its save
 * starts but only becomes visible when the save finishes, so a slow save from another phone can
 * appear "in the past". Reading the overlap again is harmless: merging the same row twice changes nothing.
 */
const OVERLAP_MS = 5 * 60_000;
const PAGE = 1000;
/** Bumped when the download logic changes, so every phone does one full re-download to fill any gaps. */
const CURSOR_VERSION = 'v2';
const cursorKey = (t: TableName) => `${DB_NAME}.${CURSOR_VERSION}.${t}`;

/** Upload rows; mark each one saved only if it was not changed again while uploading. */
async function pushTable(sb: SupabaseClient, t: TableName): Promise<string | null> {
  const markSynced = (chunk: any[]) =>
    db.transaction('rw', db.table(t), async () => {
      for (const r of chunk) {
        const cur = await db.table(t).get(r.id);
        if (cur && cur.updatedAt === r.updatedAt) await db.table(t).update(r.id, { synced: 1 });
      }
    });
  const rows = await db.table(t).where('synced').equals(0).toArray();
  let rowError: string | null = null;
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const { error } = await sb.from(t).upsert(chunk.map((r) => toRemote(t, r)));
    if (!error) {
      await markSynced(chunk);
      continue;
    }
    // One bad record must not stop every other record from being saved: retry them one by one.
    let ok = 0;
    for (const r of chunk) {
      const res = await sb.from(t).upsert([toRemote(t, r)]);
      if (res.error) rowError = res.error.message;
      else {
        ok++;
        await markSynced([r]);
      }
    }
    if (ok === 0) throw error; // nothing went through: the cloud or the connection is down
  }
  return rowError;
}

/** Download everything that changed in the cloud since this phone last looked, page by page. */
async function pullTable(sb: SupabaseClient, t: TableName) {
  const saved = settings.getCursor(cursorKey(t));
  const since = saved === EPOCH ? EPOCH : new Date(Date.parse(saved) - OVERLAP_MS).toISOString();
  let newest = saved;
  let after: { ts: string; id: string } | null = null;
  for (;;) {
    let q = sb.from(t).select('*');
    // Page by (time, id) so rows saved at the same moment are never skipped between pages.
    q = after
      ? q.or(`server_updated_at.gt."${after.ts}",and(server_updated_at.eq."${after.ts}",id.gt.${after.id})`)
      : q.gt('server_updated_at', since);
    const { data, error } = await q.order('server_updated_at', { ascending: true }).order('id', { ascending: true }).limit(PAGE);
    if (error) throw error;
    if (!data?.length) break;
    await db.transaction('rw', db.table(t), async () => {
      for (const r of data) {
        const incoming = toLocal(t, r);
        const cur = await db.table(t).get(incoming.id);
        if (!cur || incoming.updatedAt > cur.updatedAt || (cur.synced === 1 && incoming.updatedAt === cur.updatedAt)) {
          await db.table(t).put(incoming);
        } else if (cur.synced === 1 && incoming.updatedAt < cur.updatedAt) {
          // The cloud holds an older copy than this phone (another phone overwrote it): upload ours again.
          await db.table(t).update(cur.id, { synced: 0 });
        }
      }
    });
    const last = data[data.length - 1];
    if (last.server_updated_at > newest) newest = last.server_updated_at;
    if (data.length < PAGE) break;
    after = { ts: last.server_updated_at, id: last.id };
  }
  // Only ever move forward, and only to a time we actually received.
  if (newest !== saved) settings.setCursor(cursorKey(t), newest);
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
    // Practice data must never reach the cloud, or it would mix with the real records.
    if (settings.testMode) return setStatus({ state: 'off', error: null });
    const sb = getClient();
    if (!sb) return setStatus({ state: 'off' });
    const { data: sess } = await sb.auth.getSession();
    if (!sess.session) return setStatus({ state: 'signed-out', email: null });
    setStatus({ email: sess.session.user.email ?? null });
    if (!navigator.onLine) return setStatus({ state: pending ? 'offline' : 'synced' });

    setStatus({ state: 'syncing', error: null });

    // 1) Upload the outbox.
    let rowError: string | null = null;
    for (const t of TABLES) rowError = (await pushTable(sb, t)) ?? rowError;

    // 2) Download changes from other phones (or everything, on a new phone).
    for (const t of TABLES) await pullTable(sb, t);

    // 3) Each phone makes its own starting price on first run. After the first sign-in the cloud copy
    //    arrives too, so keep only the oldest starting price and remove the extra (the removal syncs as well).
    if (await dedupeStartingPrice()) again = true;

    const left = await countPending();
    // A record the cloud refused is kept on the phone and retried; show it instead of claiming "saved".
    if (rowError) setStatus({ state: 'error', error: rowError, pending: left, lastSyncedAt: Date.now() });
    else setStatus({ state: left ? 'pending' : 'synced', pending: left, lastSyncedAt: Date.now() });
    // Something to upload again (e.g. the cloud had an older copy): do it now, not in a minute.
    if (left && !rowError && followUps < 3) {
      followUps++;
      again = true;
    } else followUps = 0;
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
