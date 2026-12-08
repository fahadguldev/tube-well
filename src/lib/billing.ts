import type { Payment, Rate, Session } from './types';

const MINUTE = 60_000;

/** Whole minutes between two times. Seconds are ignored. */
export function billedMinutes(startAt: number, endAt: number): number {
  return Math.max(0, Math.floor((endAt - startAt) / MINUTE));
}

/** Exact per-minute billing: (minutes ÷ 60) × rate, rounded to the nearest whole unit. */
export function amountFor(minutes: number, rate: number): number {
  return Math.round((minutes / 60) * rate);
}

/** The rate that applies at a given moment (latest rate that started at or before `at`). */
export function rateAt(rates: Rate[], at: number): number | null {
  let best: Rate | null = null;
  for (const r of rates) {
    if (r.deleted) continue;
    if (r.fromAt <= at && (!best || r.fromAt > best.fromAt)) best = r;
  }
  return best ? best.rate : null;
}

/** Amount for a session; a running session is priced up to `now`. */
export function sessionAmount(s: Session, now = Date.now()): number {
  if (s.running) return amountFor(billedMinutes(s.startAt, now), s.rate);
  return s.amount;
}

export function sessionMinutes(s: Session, now = Date.now()): number {
  if (s.running) return billedMinutes(s.startAt, now);
  return s.minutes;
}

export interface Balance {
  billed: number;
  paid: number;
  /** Positive = customer owes money, negative = advance paid. */
  due: number;
  minutes: number;
}

/** Totals for one customer (or any set of sessions/payments). Running sessions are not billed yet. */
export function balanceOf(sessions: Session[], payments: Payment[]): Balance {
  let billed = 0;
  let minutes = 0;
  let paid = 0;
  for (const s of sessions) {
    if (s.deleted || s.running) continue;
    billed += s.amount;
    minutes += s.minutes;
  }
  for (const p of payments) {
    if (p.deleted) continue;
    paid += p.amount;
  }
  return { billed, paid, due: billed - paid, minutes };
}

export interface MonthStatement {
  opening: number;
  billed: number;
  paid: number;
  closing: number;
  minutes: number;
}

/** Monthly statement: whatever was unpaid before the month carries forward as the opening balance. */
export function monthStatement(
  sessions: Session[],
  payments: Payment[],
  monthStart: number,
  monthEnd: number,
): MonthStatement {
  let opening = 0;
  let billed = 0;
  let paid = 0;
  let minutes = 0;
  for (const s of sessions) {
    if (s.deleted || s.running) continue;
    if (s.startAt < monthStart) opening += s.amount;
    else if (s.startAt < monthEnd) {
      billed += s.amount;
      minutes += s.minutes;
    }
  }
  for (const p of payments) {
    if (p.deleted) continue;
    if (p.date < monthStart) opening -= p.amount;
    else if (p.date < monthEnd) paid += p.amount;
  }
  return { opening, billed, paid, closing: opening + billed - paid, minutes };
}

export interface RateGroup {
  rate: number;
  minutes: number;
  amount: number;
  count: number;
}

/** Hours and revenue grouped by the price per hour that was charged. */
export function groupByRate(sessions: Session[]): RateGroup[] {
  const map = new Map<number, RateGroup>();
  for (const s of sessions) {
    if (s.deleted || s.running) continue;
    const g = map.get(s.rate) ?? { rate: s.rate, minutes: 0, amount: 0, count: 0 };
    g.minutes += s.minutes;
    g.amount += s.amount;
    g.count += 1;
    map.set(s.rate, g);
  }
  return [...map.values()].sort((a, b) => b.rate - a.rate);
}

export function monthRange(year: number, month: number): [number, number] {
  return [new Date(year, month, 1).getTime(), new Date(year, month + 1, 1).getTime()];
}
