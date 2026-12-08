import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { amountFor, balanceOf, billedMinutes, groupByRate, monthStatement } from './billing';
import { TubeWellDB, _setDb, db, ensureSeed } from './db';
import {
  AlreadyRunningError,
  addCustomer,
  addPayment,
  setRate,
  startSession,
  stopSession,
  undoStop,
  getRunningSession,
} from './actions';

describe('billing', () => {
  it('bills exact minutes at Rs 500/hr', () => {
    expect(amountFor(60, 500)).toBe(500);
    expect(amountFor(65, 500)).toBe(542); // 1 hr 5 min
    expect(amountFor(70, 500)).toBe(583); // 1 hr 10 min
    expect(amountFor(0, 500)).toBe(0);
  });

  it('ignores seconds', () => {
    expect(billedMinutes(0, 65 * 60_000 + 59_000)).toBe(65);
    expect(billedMinutes(1000, 0)).toBe(0);
  });
});

describe('start / stop / payments', () => {
  beforeEach(async () => {
    const fresh = new TubeWellDB(`test-${Math.random()}`);
    _setDb(fresh);
    await ensureSeed();
  });

  it('only one customer can run at a time', async () => {
    const a = await addCustomer('Ahmed', '');
    const b = await addCustomer('Bilal', '0300');
    await startSession(a);
    await expect(startSession(b)).rejects.toBeInstanceOf(AlreadyRunningError);
  });

  it('stop saves minutes and amount using the rate from start time', async () => {
    const a = await addCustomer('Ahmed', '');
    const s = await startSession(a);
    expect(s.rate).toBe(500);
    await setRate(600); // price changes while running
    const done = await stopSession(s.id, s.startAt + 65 * 60_000);
    expect(done.minutes).toBe(65);
    expect(done.amount).toBe(542);
    expect(await getRunningSession()).toBeUndefined();

    // New sessions use the new price.
    const s2 = await startSession(a);
    expect(s2.rate).toBe(600);
  });

  it('undo stop resumes the timer', async () => {
    const a = await addCustomer('Ahmed', '');
    const s = await startSession(a);
    await stopSession(s.id, s.startAt + 10 * 60_000);
    await undoStop(s.id);
    expect((await getRunningSession())?.id).toBe(s.id);
  });

  it('payments reduce the balance, and month statement carries forward', async () => {
    const a = await addCustomer('Ahmed', '');
    const s = await startSession(a);
    await stopSession(s.id, s.startAt + 20 * 60 * 60_000); // 20 hours = 10,000
    await addPayment(a, 5000, Date.now(), '');
    const sessions = await db.sessions.toArray();
    const payments = await db.payments.toArray();
    const bal = balanceOf(sessions, payments);
    expect(bal.billed).toBe(10000);
    expect(bal.paid).toBe(5000);
    expect(bal.due).toBe(5000);

    const future = Date.now() + 40 * 86400_000;
    const st = monthStatement(sessions, payments, future, future + 30 * 86400_000);
    expect(st.opening).toBe(5000);
    expect(st.closing).toBe(5000);

    expect(groupByRate(sessions)).toEqual([{ rate: 500, minutes: 1200, amount: 10000, count: 1 }]);
  });
});
