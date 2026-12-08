import { db } from './db';
import { notifyLocalChange as onLocalChangeNotify } from './actions';
import type { Customer, Payment, Rate, Session } from './types';
import { settings } from './settings';
import { downloadFile } from './device';

export interface BackupFile {
  app: 'tube-well';
  version: 1;
  exportedAt: number;
  customers: Customer[];
  sessions: Session[];
  payments: Payment[];
  rates: Rate[];
}

export async function makeBackup(): Promise<BackupFile> {
  return {
    app: 'tube-well',
    version: 1,
    exportedAt: Date.now(),
    customers: await db.customers.toArray(),
    sessions: await db.sessions.toArray(),
    payments: await db.payments.toArray(),
    rates: await db.rates.toArray(),
  };
}

/** Merge a backup into the phone: newer record wins, nothing is lost. */
export async function restoreBackup(file: BackupFile) {
  if (file?.app !== 'tube-well') throw new Error('Not a Tube-Well backup file');
  await db.transaction('rw', [db.customers, db.sessions, db.payments, db.rates], async () => {
    for (const [table, rows] of [
      [db.customers, file.customers],
      [db.sessions, file.sessions],
      [db.payments, file.payments],
      [db.rates, file.rates],
    ] as const) {
      for (const r of rows ?? []) {
        const cur = await (table as any).get(r.id);
        if (!cur || r.updatedAt > cur.updatedAt) await (table as any).put({ ...r, synced: 0 });
      }
    }
  });
  onLocalChangeNotify();
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csvRow = (cells: unknown[]) => cells.map(csvCell).join(',');
const dt = (ts: number | null) => (ts ? new Date(ts).toLocaleString('en-GB') : '');

/** One CSV that opens in Excel: customer summary, then sessions, then payments. */
export async function makeCsv(currency: string): Promise<string> {
  const customers = (await db.customers.toArray()).filter((c) => !c.deleted);
  const sessions = (await db.sessions.toArray()).filter((s) => !s.deleted).sort((a, b) => a.startAt - b.startAt);
  const payments = (await db.payments.toArray()).filter((p) => !p.deleted).sort((a, b) => a.date - b.date);
  const name = new Map(customers.map((c) => [c.id, c.name]));
  const lines: string[] = [];

  lines.push('CUSTOMERS');
  lines.push(csvRow(['Name', 'Phone', 'Total minutes', 'Total hours', `Total bill (${currency})`, `Total paid (${currency})`, `Balance due (${currency})`]));
  for (const c of customers) {
    const cs = sessions.filter((s) => s.customerId === c.id && !s.running);
    const cp = payments.filter((p) => p.customerId === c.id);
    const mins = cs.reduce((a, s) => a + s.minutes, 0);
    const bill = cs.reduce((a, s) => a + s.amount, 0);
    const paid = cp.reduce((a, p) => a + p.amount, 0);
    lines.push(csvRow([c.name, c.phone, mins, (mins / 60).toFixed(2), bill, paid, bill - paid]));
  }

  lines.push('');
  lines.push('TUBE-WELL TIME');
  lines.push(csvRow(['Customer', 'Start', 'End', 'Minutes', `Rate per hour (${currency})`, `Amount (${currency})`, 'Note', 'Edited']));
  for (const s of sessions) {
    lines.push(csvRow([name.get(s.customerId) ?? '', dt(s.startAt), s.running ? 'RUNNING' : dt(s.endAt), s.minutes, s.rate, s.amount, s.note, s.edited ? 'yes' : '']));
  }

  lines.push('');
  lines.push('PAYMENTS');
  lines.push(csvRow(['Customer', 'Date', `Amount (${currency})`, 'Note']));
  for (const p of payments) lines.push(csvRow([name.get(p.customerId) ?? '', dt(p.date), p.amount, p.note]));

  // BOM so Excel reads Urdu names correctly.
  return '﻿' + lines.join('\r\n');
}

// ---------- Backup to WhatsApp / Google Drive + weekly reminder ----------

export const BACKUP_EVERY_MS = 7 * 86_400_000;
const SNOOZE_MS = 86_400_000;

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
export function onBackupChange(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Is the weekly reminder due right now? */
export function backupDue(now = Date.now()): boolean {
  if (settings.testMode) return false;
  if (now < settings.backupSnoozeUntil) return false;
  const since = settings.lastBackupAt || settings.firstUseAt;
  return now - since >= BACKUP_EVERY_MS;
}

export function snoozeBackup() {
  settings.backupSnoozeUntil = Date.now() + SNOOZE_MS;
  emit();
}

function markBackedUp() {
  settings.lastBackupAt = Date.now();
  settings.backupSnoozeUntil = 0;
  emit();
}

/**
 * Makes the backup file and opens the phone's share menu (WhatsApp, Google Drive, Gmail…),
 * so the copy leaves the phone. Falls back to a normal download where sharing files isn't possible
 * (desktop browsers). Android only shares certain file types, so a .txt copy is used if .json is refused.
 */
export async function saveBackup(): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const stamp = new Date().toISOString().slice(0, 10);
  const json = JSON.stringify(await makeBackup());
  const candidates = [
    new File([json], `tube-well-backup-${stamp}.json`, { type: 'application/json' }),
    new File([json], `tube-well-backup-${stamp}.txt`, { type: 'text/plain' }),
  ];
  const file = typeof navigator.canShare === 'function' ? candidates.find((f) => navigator.canShare({ files: [f] })) : undefined;
  if (file) {
    try {
      await navigator.share({ files: [file], title: file.name });
      markBackedUp();
      return 'shared';
    } catch (e: any) {
      if (e?.name === 'AbortError') return 'cancelled';
      // Any other share failure: fall through to a download.
    }
  }
  downloadFile(candidates[0].name, json, 'application/json');
  markBackedUp();
  return 'downloaded';
}
