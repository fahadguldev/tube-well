import type { Lang } from './settings';

const locale = (lang: Lang) => (lang === 'ur' ? 'ur-PK' : 'en-GB');

/** Whole number with thousands separators, always Western digits for clarity. */
export function formatNumber(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

export function formatMoney(n: number, currency: string): string {
  const sign = n < 0 ? '-' : '';
  return `${sign}${currency} ${formatNumber(Math.abs(n))}`;
}

export function formatDuration(minutes: number, hr: string, min: string): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} ${min}`;
  return `${h} ${hr} ${m} ${min}`;
}

/** Live clock style: 1:05:09 */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatDate(ts: number, lang: Lang): string {
  return new Date(ts).toLocaleDateString(locale(lang), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    numberingSystem: 'latn',
  } as Intl.DateTimeFormatOptions);
}

export function formatTime(ts: number, lang: Lang): string {
  return new Date(ts).toLocaleTimeString(locale(lang), {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    numberingSystem: 'latn',
  } as Intl.DateTimeFormatOptions);
}

export function formatMonth(year: number, month: number, lang: Lang): string {
  return new Date(year, month, 1).toLocaleDateString(locale(lang), {
    month: 'long',
    year: 'numeric',
    numberingSystem: 'latn',
  } as Intl.DateTimeFormatOptions);
}

/** For <input type="datetime-local"> */
export function toLocalInput(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function fromLocalInput(v: string): number {
  return new Date(v).getTime();
}

/** For <input type="date"> */
export function toDateInput(ts: number): string {
  return toLocalInput(ts).slice(0, 10);
}

export function fromDateInput(v: string): number {
  const [y, m, d] = v.split('-').map(Number);
  const now = new Date();
  // Keep the current time-of-day so ordering within a day stays natural.
  return new Date(y, m - 1, d, now.getHours(), now.getMinutes()).getTime();
}
