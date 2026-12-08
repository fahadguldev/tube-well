import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { getSyncStatus, subscribeSync } from './sync';
import type { Customer, Session } from './types';
import { backupDue, onBackupChange, saveBackup, snoozeBackup } from './backup';
import { settings } from './settings';

export function useCustomers(): Customer[] | undefined {
  return useLiveQuery(async () => (await db.customers.toArray()).filter((c) => !c.deleted), []);
}

export function useCustomer(id: string): Customer | null | undefined {
  return useLiveQuery(async () => (await db.customers.get(id)) ?? null, [id]);
}

export function useAllSessions() {
  return useLiveQuery(async () => (await db.sessions.toArray()).filter((s) => !s.deleted), []);
}

export function useAllPayments() {
  return useLiveQuery(async () => (await db.payments.toArray()).filter((p) => !p.deleted), []);
}

export function useCustomerSessions(customerId: string) {
  return useLiveQuery(
    async () =>
      (await db.sessions.where('customerId').equals(customerId).toArray())
        .filter((s) => !s.deleted)
        .sort((a, b) => b.startAt - a.startAt),
    [customerId],
  );
}

export function useCustomerPayments(customerId: string) {
  return useLiveQuery(
    async () =>
      (await db.payments.where('customerId').equals(customerId).toArray())
        .filter((p) => !p.deleted)
        .sort((a, b) => b.date - a.date),
    [customerId],
  );
}

export function useRunning(): { session: Session; customer: Customer | undefined } | null | undefined {
  return useLiveQuery(async () => {
    const s = (await db.sessions.where('running').equals(1).toArray()).find((x) => !x.deleted);
    if (!s) return null;
    return { session: s, customer: await db.customers.get(s.customerId) };
  }, []);
}

export function useRates() {
  return useLiveQuery(async () => (await db.rates.toArray()).filter((r) => !r.deleted).sort((a, b) => b.fromAt - a.fromAt), []);
}

export function useSyncStatus() {
  const [s, setS] = useState(getSyncStatus());
  useEffect(() => subscribeSync(setS), []);
  return s;
}

/** Weekly backup reminder state; re-checks when a backup is made, on "Later", and every 10 minutes. */
export function useBackupReminder() {
  const read = () => ({ due: backupDue(), lastAt: settings.lastBackupAt });
  const [s, setS] = useState(read);
  useEffect(() => {
    const update = () => setS(read());
    const off = onBackupChange(update);
    const id = setInterval(update, 10 * 60_000);
    window.addEventListener('focus', update);
    return () => {
      off();
      clearInterval(id);
      window.removeEventListener('focus', update);
    };
  }, []);
  const days = s.lastAt ? Math.floor((Date.now() - s.lastAt) / 86_400_000) : null;
  return { ...s, days, snooze: snoozeBackup, save: saveBackup };
}
