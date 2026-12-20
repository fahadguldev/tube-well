/** Small per-device settings kept in localStorage. All access is wrapped so a blocked storage never crashes the app. */

export type Lang = 'en' | 'ur';

const KEYS = {
  lang: 'tw.lang',
  currency: 'tw.currency',
  pinHash: 'tw.pinHash',
  testMode: 'tw.testMode',
  countryCode: 'tw.countryCode',
  supabaseUrl: 'tw.supabaseUrl',
  supabaseKey: 'tw.supabaseKey',
  lastBackupAt: 'tw.lastBackupAt',
  backupSnoozeUntil: 'tw.backupSnoozeUntil',
  firstUseAt: 'tw.firstUseAt',
} as const;

const num = (key: string) => Number(get(key)) || 0;

function get(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function set(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage unavailable — ignore */
  }
}

export const settings = {
  get lang(): Lang {
    return get(KEYS.lang) === 'ur' ? 'ur' : 'en';
  },
  set lang(v: Lang) {
    set(KEYS.lang, v);
  },
  get currency(): string {
    return get(KEYS.currency) ?? 'Rs';
  },
  set currency(v: string) {
    set(KEYS.currency, v);
  },
  get pinHash(): string | null {
    return get(KEYS.pinHash);
  },
  set pinHash(v: string | null) {
    set(KEYS.pinHash, v);
  },
  get testMode(): boolean {
    return get(KEYS.testMode) === '1';
  },
  set testMode(v: boolean) {
    set(KEYS.testMode, v ? '1' : null);
  },
  get countryCode(): string {
    // Pakistan by default, so local numbers (0300…) open the right WhatsApp chat with no setup.
    return get(KEYS.countryCode) || '92';
  },
  set countryCode(v: string) {
    set(KEYS.countryCode, v);
  },
  get supabaseUrl(): string {
    return (import.meta.env.VITE_SUPABASE_URL as string | undefined) || get(KEYS.supabaseUrl) || '';
  },
  set supabaseUrl(v: string) {
    set(KEYS.supabaseUrl, v || null);
  },
  get supabaseKey(): string {
    return (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || get(KEYS.supabaseKey) || '';
  },
  set supabaseKey(v: string) {
    set(KEYS.supabaseKey, v || null);
  },
  /** When a backup file was last saved / shared from this phone (ms, 0 = never). */
  get lastBackupAt(): number {
    return num(KEYS.lastBackupAt);
  },
  set lastBackupAt(v: number) {
    set(KEYS.lastBackupAt, String(v));
  },
  /** "Later" on the backup reminder hides it until this time. */
  get backupSnoozeUntil(): number {
    return num(KEYS.backupSnoozeUntil);
  },
  set backupSnoozeUntil(v: number) {
    set(KEYS.backupSnoozeUntil, v ? String(v) : null);
  },
  /** First time the app was opened on this phone (set on first read). */
  get firstUseAt(): number {
    let v = num(KEYS.firstUseAt);
    if (!v) {
      v = Date.now();
      set(KEYS.firstUseAt, String(v));
    }
    return v;
  },
  /** Sync cursor is kept per database so test mode never mixes with real data. */
  getCursor(dbName: string): string {
    return get(`tw.cursor.${dbName}`) ?? '1970-01-01T00:00:00Z';
  },
  setCursor(dbName: string, v: string | null) {
    set(`tw.cursor.${dbName}`, v);
  },
};

export async function hashPin(pin: string): Promise<string> {
  const data = new TextEncoder().encode(`tube-well:${pin}`);
  if (globalThis.crypto?.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback for non-secure contexts (e.g. testing over plain http on a LAN IP).
  let h = 5381;
  for (const b of data) h = ((h << 5) + h + b) | 0;
  return `djb2-${h >>> 0}`;
}
