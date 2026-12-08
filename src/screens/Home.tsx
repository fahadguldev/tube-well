import { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar, BalanceChip, Btn, Empty, SectionTitle } from '../components/ui';
import { Icon } from '../components/Icon';
import { SyncBadge } from '../components/SyncBadge';
import { useSheets } from '../components/sheets';
import { useI18n } from '../lib/i18n';
import { useAllPayments, useAllSessions, useBackupReminder, useCustomers, useRates, useRunning } from '../lib/hooks';
import { useToast } from '../components/providers';
import { navigate } from '../lib/router';
import { buzz, useInstallPrompt, useNow } from '../lib/device';
import { formatClock, formatTime } from '../lib/format';
import { rateAt, sessionAmount } from '../lib/billing';
import type { Customer, Session } from '../lib/types';
import { matchScore } from '../lib/search';

const FORGOT_MS = 12 * 3600_000;

export function Home() {
  const { t, lang, setLang } = useI18n();
  const customers = useCustomers();
  const sessions = useAllSessions();
  const payments = useAllPayments();
  const running = useRunning();
  const sheets = useSheets();
  const [q, setQ] = useState('');
  const [canInstall, install] = useInstallPrompt();

  const dueById = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of sessions ?? []) if (!s.running) m.set(s.customerId, (m.get(s.customerId) ?? 0) + s.amount);
    for (const p of payments ?? []) m.set(p.customerId, (m.get(p.customerId) ?? 0) - p.amount);
    return m;
  }, [sessions, payments]);

  const searching = q.trim().length > 0;
  const list = useMemo(() => {
    const runningId = running?.session.customerId;
    const all = customers ?? [];
    if (!searching) return [...all].sort((a, b) => (a.id === runningId ? -1 : b.id === runningId ? 1 : b.lastActiveAt - a.lastActiveAt));
    return all
      .map((c) => [c, matchScore(c, q)] as const)
      .filter(([, s]) => s > 0)
      .sort((a, b) => b[1] - a[1] || a[0].name.localeCompare(b[0].name))
      .map(([c]) => c);
  }, [customers, q, searching, running]);

  const clearSearch = () => setQ('');

  // While typing, keep the first results right under the pinned search box (not scrolled away above it).
  const listTop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = listTop.current;
    if (!el || !q) return;
    const y = el.getBoundingClientRect().top;
    if (y < 72) window.scrollBy({ top: y - 80 });
  }, [q]);

  return (
    <div className="pb-40">
      <header className="mx-auto max-w-xl px-4 pt-4 pb-2 flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-field-600 text-white shadow-card">
          <Icon name="drop" size={24} />
        </span>
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-extrabold tracking-tight truncate">{t('appName')}</h1>
          <SyncBadge />
        </div>
        <button
          type="button"
          onClick={() => {
            buzz(15);
            setLang(lang === 'en' ? 'ur' : 'en');
          }}
          className="press h-10 rounded-full bg-white border border-line px-3.5 text-[15px] font-bold shadow-card"
        >
          {lang === 'en' ? 'اردو' : 'English'}
        </button>
      </header>

      <main className="mx-auto max-w-xl px-4 space-y-3">
        <WellCard running={running ?? null} sessions={sessions ?? []} payments={payments ?? []} />

        {(customers?.length ?? 0) > 0 && <BackupReminder />}

        {canInstall && (
          <Btn block variant="dark" icon="install" onClick={install}>
            {t('install')}
          </Btn>
        )}

        {(customers?.length ?? 0) > 1 && (
          <div className="sticky top-0 z-20 -mx-4 px-4 pt-2 pb-2 bg-paper/95 backdrop-blur-md">
            <div className="relative">
              <span className={`absolute top-1/2 -translate-y-1/2 start-4 ${searching ? 'text-field-600' : 'text-ink-mute'}`}>
                <Icon name="search" size={22} />
              </span>
              <input
                type="text"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                dir="auto"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') clearSearch();
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                placeholder={t('search')}
                className={`w-full h-14 rounded-2xl border-2 bg-white ps-12 pe-14 text-lg font-semibold outline-none shadow-card transition-colors text-left rtl:text-right ${
                  searching ? 'border-field-500' : 'border-line focus:border-field-500'
                }`}
              />
              {searching && (
                <button
                  type="button"
                  aria-label={t('clearSearch')}
                  onClick={() => {
                    buzz(15);
                    clearSearch();
                  }}
                  className="press absolute top-1/2 -translate-y-1/2 end-2 h-10 w-10 rounded-full bg-paper text-ink-soft flex items-center justify-center"
                >
                  <Icon name="x" size={20} stroke={2.6} />
                </button>
              )}
            </div>
          </div>
        )}

        <div ref={listTop} />
        <SectionTitle>
          {searching ? t('found', { n: list.length }) : `${t('customers')} · ${customers?.length ?? 0}`}
        </SectionTitle>

        {customers === undefined ? null : customers.length === 0 ? (
          <Empty>{t('noCustomers')}</Empty>
        ) : list.length === 0 ? (
          <div className="space-y-3">
            <Empty icon="search">{t('noMatch')}</Empty>
            <Btn block variant="soft" icon="plus" onClick={() => sheets.openCustomer(undefined, q.trim())}>
              {t('addAsNew', { name: q.trim() })}
            </Btn>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {list.map((c) => (
              <CustomerRow
                key={c.id}
                customer={c}
                due={dueById.get(c.id) ?? 0}
                runningSession={running?.session.customerId === c.id ? running.session : null}
                onStart={() => {
                  sheets.start(c);
                  if (searching) {
                    clearSearch();
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                }}
                onStop={(s) => sheets.stop(s, c.name)}
                onPay={() => sheets.openPayment(c)}
              />
            ))}
          </ul>
        )}
      </main>

      <button
        type="button"
        onClick={() => {
          buzz(25);
          sheets.openCustomer();
        }}
        className="press fixed bottom-[92px] end-4 z-30 h-14 rounded-2xl bg-field-600 text-white ps-4 pe-5 font-extrabold text-base flex items-center gap-2 shadow-[0_10px_24px_-8px_rgba(28,107,64,.7)]"
      >
        <Icon name="plus" size={24} stroke={2.6} />
        {t('newCustomer')}
      </button>
    </div>
  );
}

function CustomerRow({
  customer,
  due,
  runningSession,
  onStart,
  onStop,
  onPay,
}: {
  customer: Customer;
  due: number;
  runningSession: Session | null;
  onStart: () => void;
  onStop: (s: Session) => void;
  onPay: () => void;
}) {
  const { t } = useI18n();
  const live = !!runningSession;
  return (
    <li
      className={`rounded-3xl bg-white p-3 shadow-card border-2 transition-colors ${live ? 'border-water-400 bg-water-50/40' : 'border-transparent'}`}
    >
      <button
        type="button"
        onClick={() => {
          buzz(15);
          navigate({ name: 'customer', id: customer.id });
        }}
        className="flex w-full items-center gap-3 text-start px-0.5"
      >
        <Avatar name={customer.name} live={live} size={44} />
        <span dir="auto" className="min-w-0 flex-1 text-lg font-extrabold leading-tight truncate text-left rtl:text-right">
          {customer.name}
        </span>
        {live ? <LiveClock session={runningSession!} /> : <BalanceChip due={due} />}
        <Icon name="chevron" size={18} className="text-ink-mute -ms-1" />
      </button>
      <div className="mt-3 grid grid-cols-[1fr_1.4fr] gap-2">
        <Btn variant="soft" icon="wallet" onClick={onPay}>
          {t('payment')}
        </Btn>
        {live ? (
          <Btn variant="danger" icon="stop" onClick={() => onStop(runningSession!)}>
            {t('stop')}
          </Btn>
        ) : (
          <Btn variant="primary" icon="play" onClick={onStart}>
            {t('start')}
          </Btn>
        )}
      </div>
    </li>
  );
}

function LiveClock({ session }: { session: Session }) {
  const now = useNow();
  return (
    <span className="inline-flex items-center gap-1.5 text-[15px] font-extrabold text-water-600 num" dir="ltr">
      <span className="h-2 w-2 rounded-full bg-water-500 animate-pulse" />
      {formatClock(now - session.startAt)}
    </span>
  );
}

/** Top status card: live running timer with one big Stop, or today's summary when off. */
function WellCard({
  running,
  sessions,
  payments,
}: {
  running: { session: Session; customer: Customer | undefined } | null;
  sessions: Session[];
  payments: { amount: number; date: number }[];
}) {
  const { t, money, lang } = useI18n();
  const now = useNow();
  const sheets = useSheets();
  const rates = useRates() ?? [];

  if (running) {
    const { session, customer } = running;
    const name = customer?.name ?? '?';
    const long = now - session.startAt > FORGOT_MS;
    return (
      <section className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-water-900 via-water-800 to-water-500 text-white shadow-lift">
        <Waves />
        <div className="relative p-5">
          <div className="flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-[.1em] text-water-50/90">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-70" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white" />
            </span>
            {t('wellOn')}
          </div>
          <button
            type="button"
            onClick={() => customer && navigate({ name: 'customer', id: customer.id })}
            className="mt-2 flex items-center gap-2 text-2xl font-extrabold max-w-full"
          >
            <span className="truncate">{name}</span>
            <Icon name="chevron" size={22} className="opacity-70" />
          </button>
          <div className="mt-1 text-[56px] leading-none font-extrabold num tracking-tight" dir="ltr">
            {formatClock(now - session.startAt)}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] font-bold text-water-50/90 num">
            <span className="rounded-lg bg-white/15 px-2 py-0.5 text-white">
              {money(sessionAmount(session, now))} {t('soFar')}
            </span>
            <span>
              {money(session.rate)}
              {t('perHour')}
            </span>
            <span>· {t('startedAt', { time: formatTime(session.startAt, lang) })}</span>
          </div>
          {long && (
            <div className="mt-3 flex items-center gap-2 rounded-xl bg-wheat-400 text-ink px-3 py-2 text-sm font-extrabold">
              <Icon name="alert" size={18} />
              {t('forgot')}
            </div>
          )}
          <button
            type="button"
            onClick={() => sheets.stop(session, name)}
            className="press mt-4 w-full h-16 rounded-2xl bg-white text-owe-600 text-xl font-extrabold flex items-center justify-center gap-2.5 shadow-lift"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-owe-600 text-white">
              <Icon name="stop" size={16} />
            </span>
            {t('stop')} · {name}
          </button>
        </div>
      </section>
    );
  }

  const dayStart = new Date(new Date().setHours(0, 0, 0, 0)).getTime();
  const today = sessions.filter((s) => s.startAt >= dayStart && !s.running);
  const minutes = today.reduce((a, s) => a + s.minutes, 0);
  const billed = today.reduce((a, s) => a + s.amount, 0);
  const received = payments.filter((p) => p.date >= dayStart).reduce((a, p) => a + p.amount, 0);
  const rate = rateAt(rates, now) ?? 0;

  return (
    <section className="relative overflow-hidden rounded-[28px] bg-field-900 text-white shadow-lift">
      <svg className="absolute -end-8 -top-6 opacity-[.07]" width="180" height="180" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M12 2.7s-7 7.6-7 12.3a7 7 0 0 0 14 0c0-4.7-7-12.3-7-12.3Z" />
      </svg>
      <div className="relative p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-[.1em] text-field-100/80">
            <span className="h-2.5 w-2.5 rounded-full bg-white/30" />
            {t('wellOff')}
          </div>
          <span className="rounded-lg bg-white/10 px-2.5 py-1 text-sm font-bold num">
            {money(rate)}
            {t('perHour')}
          </span>
        </div>
        <p className="mt-2 text-lg font-bold text-field-100/90">{t('wellOffHint')}</p>
        <div className="mt-4 text-[13px] font-extrabold uppercase tracking-[.1em] text-field-100/60">{t('today')}</div>
        <div className="mt-1.5 grid grid-cols-3 gap-2">
          {[
            [t('hoursToday'), `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`],
            [t('billedToday'), money(billed)],
            [t('collectedToday'), money(received)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl bg-white/[.08] px-3 py-2.5">
              <div className="text-xs font-bold text-field-100/70">{label}</div>
              <div className="text-[16px] font-extrabold num whitespace-nowrap text-left rtl:text-right" dir="ltr">
                {value}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Weekly nudge to send a backup copy off the phone. One tap opens the share menu (WhatsApp / Drive). */
function BackupReminder() {
  const { t } = useI18n();
  const toast = useToast();
  const { due, days, snooze, save } = useBackupReminder();
  const [busy, setBusy] = useState(false);
  if (!due) return null;
  return (
    <section className="rounded-3xl bg-wheat-100 border-2 border-wheat-400/70 p-4 shadow-card animate-pop">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-wheat-400 text-ink">
          <Icon name="cloud" size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-extrabold leading-tight rtl:leading-[1.9]">{days === null ? t('backupNever') : t('backupAgo', { n: days })}</h2>
          <p className="mt-1 text-[15px] font-semibold text-ink-soft leading-snug rtl:leading-[2.1]">{t('backupBody')}</p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-[1fr_2fr] gap-2">
        <Btn variant="white" onClick={snooze}>
          {t('later')}
        </Btn>
        <Btn
          variant="primary"
          icon="upload"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await save();
              if (r !== 'cancelled') toast(t(r === 'shared' ? 'backupSaved' : 'backupDownloaded'));
            } catch (e: any) {
              toast(String(e?.message ?? e), { tone: 'bad' });
            } finally {
              setBusy(false);
            }
          }}
        >
          {t('backupNow')}
        </Btn>
      </div>
    </section>
  );
}

function Waves() {
  const path = 'M0 20 Q 25 5 50 20 T 100 20 T 150 20 T 200 20 V40 H0Z';
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 overflow-hidden opacity-30">
      <svg className="absolute bottom-0 h-16 w-[200%] animate-wave" viewBox="0 0 200 40" preserveAspectRatio="none" aria-hidden>
        <path d={path} fill="rgba(255,255,255,.35)" />
      </svg>
      <svg className="absolute bottom-0 h-12 w-[200%] animate-wave-slow" viewBox="0 0 200 40" preserveAspectRatio="none" aria-hidden>
        <path d={path} fill="rgba(255,255,255,.5)" />
      </svg>
    </div>
  );
}
