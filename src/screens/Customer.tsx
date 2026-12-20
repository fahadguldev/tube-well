import { useMemo, useState } from 'react';
import { Avatar, BalanceChip, Card, Empty, IconBtn, TopBar } from '../components/ui';
import { Icon } from '../components/Icon';
import { useAdminSheets, useSheets } from '../components/sheets';
import { useI18n } from '../lib/i18n';
import { useCustomer, useCustomerPayments, useCustomerSessions, useRates, useRunning } from '../lib/hooks';
import { balanceOf, monthRange, monthStatement, rateAt, sessionAmount } from '../lib/billing';
import { buzz, useNow, useWakeLock } from '../lib/device';
import { formatClock, formatDate, formatMonth, formatTime } from '../lib/format';
import { settings } from '../lib/settings';
import { buildBillMessage, toWhatsAppNumber } from '../lib/whatsapp';
import type { Customer as CustomerT, Payment, Session } from '../lib/types';

type Item = { kind: 's'; at: number; s: Session } | { kind: 'p'; at: number; p: Payment };

export function Customer({ id }: { id: string }) {
  const { t, money, duration, lang } = useI18n();
  const customer = useCustomer(id);
  const sessions = useCustomerSessions(id) ?? [];
  const payments = useCustomerPayments(id) ?? [];
  const running = useRunning();
  const rates = useRates() ?? [];
  const sheets = useSheets();
  const admin = useAdminSheets();
  const now = useNow();
  const balance = useMemo(() => balanceOf(sessions, payments), [sessions, payments]);
  const today = new Date();
  const [ym, setYm] = useState({ y: today.getFullYear(), m: today.getMonth() });

  const mine = running && running.session.customerId === id ? running.session : null;
  useWakeLock(!!mine);

  if (customer === undefined) return null;
  if (customer === null || customer.deleted) {
    return (
      <div>
        <TopBar title="" />
        <Empty>{t('noMatch')}</Empty>
      </div>
    );
  }

  const [from, to] = monthRange(ym.y, ym.m);
  const st = monthStatement(sessions, payments, from, to);
  const isCurrentMonth = ym.y === today.getFullYear() && ym.m === today.getMonth();
  const items: Item[] = [
    ...sessions.filter((s) => s.startAt >= from && s.startAt < to).map((s) => ({ kind: 's' as const, at: s.startAt, s })),
    ...payments.filter((p) => p.date >= from && p.date < to).map((p) => ({ kind: 'p' as const, at: p.date, p })),
  ].sort((a, b) => b.at - a.at);

  // Group timeline by day.
  const days: { label: string; items: Item[] }[] = [];
  for (const it of items) {
    const label = formatDate(it.at, lang);
    const last = days[days.length - 1];
    if (last?.label === label) last.items.push(it);
    else days.push({ label, items: [it] });
  }

  const shiftMonth = (d: number) => {
    buzz(15);
    const dt = new Date(ym.y, ym.m + d, 1);
    setYm({ y: dt.getFullYear(), m: dt.getMonth() });
  };

  const whatsapp = () => {
    const recent = sessions
      .filter((s) => !s.running)
      .slice(0, 5)
      .map((s) => ({ date: formatDate(s.startAt, lang), time: duration(s.minutes), amount: money(s.amount) }));
    const msg = buildBillMessage(
      {
        name: customer.name,
        date: formatDate(Date.now(), lang),
        time: duration(balance.minutes),
        billed: money(balance.billed),
        paid: money(balance.paid),
        due: balance.due,
        dueText: money(Math.abs(balance.due)),
        recent,
      },
      {
        greeting: t('waGreeting'),
        title: t('waTitle'),
        totalTime: t('waTotalTime'),
        totalBill: t('waTotalBill'),
        paid: t('waPaid'),
        remaining: t('waRemaining'),
        allClear: t('waAllClear'),
        advance: t('waAdvance'),
        recent: t('waRecent'),
        thanks: t('waThanks'),
      },
    );
    // Opens this customer's own chat directly when a number is saved.
    const phone = toWhatsAppNumber(customer.phone, settings.countryCode);
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank');
  };

  const currentRate = rateAt(rates, now) ?? 0;

  return (
    <div className="pb-16">
      <TopBar title={customer.name} right={<IconBtn icon="edit" label={t('editCustomer')} variant="ghost" onClick={() => admin.editCustomerAdmin(customer)} />} />

      <main className="mx-auto max-w-xl px-4 pt-3 space-y-3">
        {/* Profile + balance */}
        <Card className="p-4">
          <div className="flex items-center gap-3">
            <Avatar name={customer.name} size={56} live={!!mine} />
            <div className="flex-1 min-w-0">
              <div className="text-2xl font-extrabold truncate">{customer.name}</div>
              {customer.phone && (
                <div className="text-[15px] font-semibold text-ink-mute num" dir="ltr">
                  {customer.phone}
                </div>
              )}
            </div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            <Mini label={t('billed')} value={money(balance.billed)} />
            <Mini label={t('paid')} value={money(balance.paid)} tone="text-field-600" />
            <Mini label={t('balance')} value={money(Math.abs(balance.due))} tone={balance.due > 0 ? 'text-owe-600' : balance.due < 0 ? 'text-adv-600' : 'text-field-600'} />
          </div>
          <div className="mt-3 flex items-center justify-between">
            <BalanceChip due={balance.due} big />
            <span className="text-sm font-bold text-ink-mute num">
              {t('totalTime')}: {duration(balance.minutes)}
            </span>
          </div>
        </Card>

        {/* Live timer for this customer */}
        {mine && (
          <section className="rounded-3xl bg-gradient-to-br from-water-800 to-water-500 text-white p-4 shadow-lift">
            <div className="flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-[.1em] text-water-50/90">
              <span className="h-2.5 w-2.5 rounded-full bg-white animate-pulse" />
              {t('running')} · {t('startedAt', { time: formatTime(mine.startAt, lang) })}
            </div>
            <div className="flex items-end justify-between gap-2 mt-1">
              <div className="text-5xl font-extrabold num tracking-tight" dir="ltr">
                {formatClock(now - mine.startAt)}
              </div>
              <div className="text-xl font-extrabold num pb-1">{money(sessionAmount(mine, now))}</div>
            </div>
          </section>
        )}

        {/* Main actions: everything one tap away */}
        <div className="grid grid-cols-4 gap-2">
          {mine ? (
            <Action icon="stop" label={t('stop')} tone="bg-owe-600 text-white" onClick={() => sheets.stop(mine, customer.name)} />
          ) : (
            <Action icon="play" label={t('start')} tone="bg-field-600 text-white" onClick={() => sheets.start(customer)} />
          )}
          <Action icon="wallet" label={t('payment')} tone="bg-wheat-100 text-ink" onClick={() => sheets.openPayment(customer)} />
          <Action icon="message" label={t('whatsapp')} tone="bg-white text-ink" onClick={whatsapp} />
          <Action
            icon="phone"
            label={t('call')}
            tone="bg-white text-ink"
            disabled={!customer.phone}
            onClick={() => (location.href = `tel:${customer.phone}`)}
          />
        </div>

        {/* Add time by hand: right under the main actions so no scrolling is needed */}
        <button
          type="button"
          onClick={() => admin.editSessionAdmin(customer.id, currentRate)}
          className="press w-full h-12 rounded-2xl border-2 border-dashed border-line text-ink-mute font-bold flex items-center justify-center gap-2"
        >
          <Icon name="lock" size={16} />
          {t('addSession')}
        </button>

        {/* Month statement */}
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <IconBtn icon="back" label="previous" variant="white" size={40} onClick={() => shiftMonth(-1)} />
            <div className="flex-1 text-center text-lg font-extrabold">{formatMonth(ym.y, ym.m, lang)}</div>
            <IconBtn icon="chevron" label="next" variant="white" size={40} disabled={isCurrentMonth} onClick={() => shiftMonth(1)} />
          </div>
          <dl className="mt-3 space-y-1.5 text-[15px] num">
            <Line label={t('opening')} value={money(st.opening)} />
            <Line label={`${t('thisMonthBill')} · ${duration(st.minutes)}`} value={`+ ${money(st.billed)}`} />
            <Line label={t('thisMonthPaid')} value={`− ${money(st.paid)}`} tone="text-field-600" />
            <div className="border-t border-dashed border-line pt-2 mt-2">
              <Line label={t('closing')} value={money(st.closing)} tone={st.closing > 0 ? 'text-owe-600' : 'text-field-600'} bold />
            </div>
          </dl>
        </Card>

        {/* Timeline */}
        {days.length === 0 ? (
          <Empty icon="calendar">{t('noActivity')}</Empty>
        ) : (
          days.map((d) => (
            <div key={d.label}>
              <div className="px-1 pt-2 pb-1.5 text-[13px] font-extrabold uppercase tracking-[.08em] text-ink-mute">{d.label}</div>
              <Card className="divide-y divide-line/70 overflow-hidden">
                {d.items.map((it) =>
                  it.kind === 's' ? (
                    <SessionRow key={it.s.id} s={it.s} onEdit={() => !it.s.running && admin.editSessionAdmin(customer.id, it.s.rate, it.s)} />
                  ) : (
                    <PaymentRow key={it.p.id} p={it.p} onEdit={() => admin.editPaymentAdmin(customer, it.p)} />
                  ),
                )}
              </Card>
            </div>
          ))
        )}

      </main>
    </div>
  );
}

function Mini({ label, value, tone = 'text-ink' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl bg-paper px-2 py-2.5">
      <div className="text-xs font-bold text-ink-mute">{label}</div>
      <div className={`text-[17px] font-extrabold num truncate ${tone}`}>{value}</div>
    </div>
  );
}

function Line({ label, value, tone = 'text-ink', bold }: { label: string; value: string; tone?: string; bold?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className={`text-ink-soft ${bold ? 'font-extrabold text-ink' : 'font-semibold'}`}>{label}</dt>
      <dd className={`font-extrabold ${tone} ${bold ? 'text-lg' : ''}`}>{value}</dd>
    </div>
  );
}

function Action({ icon, label, tone, onClick, disabled }: { icon: string; label: string; tone: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        buzz(25);
        onClick();
      }}
      className={`press flex flex-col items-center justify-center gap-1.5 rounded-3xl h-[84px] font-extrabold text-[13px] tracking-tight shadow-card disabled:opacity-35 ${tone}`}
    >
      <Icon name={icon} size={24} />
      <span className="whitespace-nowrap">{label}</span>
    </button>
  );
}

function SessionRow({ s, onEdit }: { s: Session; onEdit: () => void }) {
  const { t, money, duration, lang } = useI18n();
  return (
    <button type="button" onClick={onEdit} className="w-full flex items-center gap-3 px-4 py-3 text-start active:bg-paper">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${s.running ? 'bg-water-500 text-white' : 'bg-water-50 text-water-600'}`}>
        <Icon name={s.running ? 'drop' : 'clock'} size={20} />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[15px] font-extrabold num" dir="ltr">
          {formatTime(s.startAt, lang)} → {s.endAt ? formatTime(s.endAt, lang) : '…'}
        </span>
        <span className="block text-[13px] font-semibold text-ink-mute num">
          {s.running ? t('running') : `${duration(s.minutes)} · ${money(s.rate)}${t('perHour')}`}
          {s.edited ? ` · ${t('edited')}` : ''}
          {s.note ? ` · ${s.note}` : ''}
        </span>
      </span>
      {!s.running && <span className="text-[17px] font-extrabold num">+{money(s.amount)}</span>}
    </button>
  );
}

function PaymentRow({ p, onEdit }: { p: Payment; onEdit: () => void }) {
  const { t, money } = useI18n();
  return (
    <button type="button" onClick={onEdit} className="w-full flex items-center gap-3 px-4 py-3 text-start active:bg-paper">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-field-50 text-field-600">
        <Icon name="wallet" size={20} />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[15px] font-extrabold">{t('paymentReceived')}</span>
        <span className="block text-[13px] font-semibold text-ink-mute truncate">
          {p.note || '—'}
          {p.edited ? ` · ${t('edited')}` : ''}
        </span>
      </span>
      <span className="text-[17px] font-extrabold text-field-600 num">−{money(p.amount)}</span>
    </button>
  );
}

export type { CustomerT };
