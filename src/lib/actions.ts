import { db } from './db';
import { amountFor, billedMinutes, rateAt } from './billing';
import type { Customer, Payment, Session } from './types';

/** Listeners (the sync engine) are told whenever something changes locally. */
const listeners = new Set<() => void>();
export function onLocalChange(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function changed() {
  listeners.forEach((fn) => fn());
}
export const notifyLocalChange = changed;

const uuid = () => crypto.randomUUID();
const stamp = () => ({ updatedAt: Date.now(), synced: 0 as const });

export class AlreadyRunningError extends Error {
  constructor(public session: Session) {
    super('Another customer is already running');
  }
}

// ---------- Customers ----------

export async function addCustomer(name: string, phone: string): Promise<string> {
  const now = Date.now();
  const c: Customer = {
    id: uuid(),
    name: name.trim(),
    phone: phone.trim(),
    lastActiveAt: now,
    createdAt: now,
    updatedAt: now,
    deleted: 0,
    synced: 0,
  };
  await db.customers.add(c);
  changed();
  return c.id;
}

export async function updateCustomer(id: string, name: string, phone: string) {
  await db.customers.update(id, { name: name.trim(), phone: phone.trim(), ...stamp() });
  changed();
}

export async function setCustomerDeleted(id: string, deleted: boolean) {
  await db.customers.update(id, { deleted: deleted ? 1 : 0, ...stamp() });
  changed();
}

// ---------- Sessions (START / STOP) ----------

export async function getRunningSession(): Promise<Session | undefined> {
  const running = await db.sessions.where('running').equals(1).toArray();
  return running.find((s) => !s.deleted);
}

/** START. Only one customer can run at a time — enforced inside a transaction. */
export async function startSession(customerId: string): Promise<Session> {
  const s = await db.transaction('rw', db.sessions, db.rates, db.customers, async () => {
    const existing = await getRunningSession();
    if (existing) throw new AlreadyRunningError(existing);
    const now = Date.now();
    const rates = await db.rates.toArray();
    const session: Session = {
      id: uuid(),
      customerId,
      startAt: now,
      endAt: null,
      running: 1,
      rate: rateAt(rates, now) ?? 0,
      minutes: 0,
      amount: 0,
      note: '',
      edited: 0,
      createdAt: now,
      updatedAt: now,
      deleted: 0,
      synced: 0,
    };
    await db.sessions.add(session);
    await db.customers.update(customerId, { lastActiveAt: now, ...stamp() });
    return session;
  });
  changed();
  return s;
}

/** STOP. Saves minutes and amount using the price from when it started. */
export async function stopSession(id: string, endAt = Date.now()): Promise<Session> {
  const s = await db.transaction('rw', db.sessions, db.customers, async () => {
    const cur = await db.sessions.get(id);
    if (!cur) throw new Error('Session not found');
    const minutes = billedMinutes(cur.startAt, endAt);
    const next: Session = {
      ...cur,
      endAt,
      running: 0,
      minutes,
      amount: amountFor(minutes, cur.rate),
      ...stamp(),
    };
    await db.sessions.put(next);
    await db.customers.update(cur.customerId, { lastActiveAt: endAt, ...stamp() });
    return next;
  });
  changed();
  return s;
}

/** Hand the tube-well from the running customer to another one in a single step. */
export async function switchSession(runningId: string, toCustomerId: string): Promise<{ stopped: Session; started: Session }> {
  const stopped = await stopSession(runningId);
  const started = await startSession(toCustomerId);
  return { stopped, started };
}

/** Undo a START pressed by mistake: the session disappears. */
export async function cancelStart(id: string) {
  await db.sessions.update(id, { deleted: 1, running: 0, ...stamp() });
  changed();
}

/** Undo a STOP (within a few seconds): the tube-well is running again. */
export async function undoStop(id: string) {
  await db.transaction('rw', db.sessions, async () => {
    const existing = await getRunningSession();
    if (existing && existing.id !== id) throw new AlreadyRunningError(existing);
    await db.sessions.update(id, { endAt: null, running: 1, minutes: 0, amount: 0, ...stamp() });
  });
  changed();
}

/** Admin: fix a session's times or price. Amount is recalculated. */
export async function editSession(
  id: string,
  patch: { startAt: number; endAt: number; rate: number; note: string },
) {
  const minutes = billedMinutes(patch.startAt, patch.endAt);
  await db.sessions.update(id, {
    startAt: patch.startAt,
    endAt: patch.endAt,
    rate: patch.rate,
    note: patch.note,
    running: 0,
    minutes,
    amount: amountFor(minutes, patch.rate),
    edited: 1,
    ...stamp(),
  });
  changed();
}

/** Admin: add a session by hand (e.g. owner forgot to press START). */
export async function addManualSession(
  customerId: string,
  startAt: number,
  endAt: number,
  rate: number,
  note: string,
) {
  const minutes = billedMinutes(startAt, endAt);
  const now = Date.now();
  await db.sessions.add({
    id: uuid(),
    customerId,
    startAt,
    endAt,
    running: 0,
    rate,
    minutes,
    amount: amountFor(minutes, rate),
    note,
    edited: 1,
    createdAt: now,
    updatedAt: now,
    deleted: 0,
    synced: 0,
  });
  changed();
}

export async function setSessionDeleted(id: string, deleted: boolean) {
  await db.sessions.update(id, { deleted: deleted ? 1 : 0, ...stamp() });
  changed();
}

// ---------- Payments ----------

export async function addPayment(customerId: string, amount: number, date: number, note: string) {
  const now = Date.now();
  const p: Payment = {
    id: uuid(),
    customerId,
    amount: Math.round(amount),
    date,
    note: note.trim(),
    edited: 0,
    createdAt: now,
    updatedAt: now,
    deleted: 0,
    synced: 0,
  };
  await db.payments.add(p);
  await db.customers.update(customerId, { lastActiveAt: now, ...stamp() });
  changed();
  return p.id;
}

export async function editPayment(id: string, amount: number, date: number, note: string) {
  await db.payments.update(id, { amount: Math.round(amount), date, note: note.trim(), edited: 1, ...stamp() });
  changed();
}

export async function setPaymentDeleted(id: string, deleted: boolean) {
  await db.payments.update(id, { deleted: deleted ? 1 : 0, ...stamp() });
  changed();
}

// ---------- Rates ----------

/** New price per hour, effective from now. Old sessions keep their old price. */
export async function setRate(rate: number) {
  const now = Date.now();
  await db.rates.add({
    id: uuid(),
    rate: Math.round(rate),
    fromAt: now,
    createdAt: now,
    updatedAt: now,
    deleted: 0,
    synced: 0,
  });
  changed();
}
