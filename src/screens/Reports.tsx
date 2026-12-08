import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Avatar, Card, Empty, IconBtn, SectionTitle, Segmented, TopBar } from '../components/ui';
import { useAdmin } from '../components/providers';
import { useSheets } from '../components/sheets';
import { useI18n } from '../lib/i18n';
import { useAllPayments, useAllSessions, useCustomers } from '../lib/hooks';
import { balanceOf, groupByRate } from '../lib/billing';
import { goBack, navigate, switchTab } from '../lib/router';
import { formatMonth } from '../lib/format';

/** Asks for the PIN when an admin screen opens; goes back if cancelled. */
export function AdminGate({ children }: { children: ReactNode }) {
  const { requireAdmin, isUnlocked } = useAdmin();
  const [ok, setOk] = useState(isUnlocked());
  useEffect(() => {
    if (ok) return;
    let alive = true;
    void requireAdmin().then((v) => {
      if (!alive) return;
      if (v) setOk(true);
      else goBack();
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ok ? <>{children}</> : null;
}

type Period = 'today' | 'thisMonth' | 'lastMonth' | 'allTime';

function periodRange(p: Period): [number, number] {
  const n = new Date();
  switch (p) {
    case 'today':
      return [new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime(), Infinity];
    case 'thisMonth':
      return [new Date(n.getFullYear(), n.getMonth(), 1).getTime(), Infinity];
    case 'lastMonth':
      return [new Date(n.getFullYear(), n.getMonth() - 1, 1).getTime(), new Date(n.getFullYear(), n.getMonth(), 1).getTime()];
    default:
      return [0, Infinity];
  }
}

export function Reports() {
  const { t, money, duration } = useI18n();
  const sessions = useAllSessions() ?? [];
  const payments = useAllPayments() ?? [];
  const customers = useCustomers() ?? [];
  const sheets = useSheets();
  const { lock } = useAdmin();
  const [period, setPeriod] = useState<Period>('thisMonth');
  const [from, to] = periodRange(period);

  const inSessions = sessions.filter((s) => s.startAt >= from && s.startAt < to);
  const inPayments = payments.filter((p) => p.date >= from && p.date < to);
  const totals = balanceOf(inSessions, inPayments);
  const groups = groupByRate(inSessions);
  const outstanding = balanceOf(sessions, payments).due;

  const owing = useMemo(
    () =>
      customers
        .map((c) => ({
          c,
          due: balanceOf(
            sessions.filter((s) => s.customerId === c.id),
            payments.filter((p) => p.customerId === c.id),
          ).due,
        }))
        .filter((x) => x.due > 0)
        .sort((a, b) => b.due - a.due),
    [customers, sessions, payments],
  );

  // Chart: daily hours for a month, monthly hours for "all time".
  const bars = useMemo(() => {
    const done = sessions.filter((s) => !s.running);
    if (period === 'allTime') {
      const now = new Date();
      return Array.from({ length: 12 }, (_, i) => {
        const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
        const a = d.getTime();
        const b = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
        const mins = done.filter((s) => s.startAt >= a && s.startAt < b).reduce((x, s) => x + s.minutes, 0);
        return { label: formatMonth(d.getFullYear(), d.getMonth(), 'en').slice(0, 3), mins };
      });
    }
    if (period === 'today') return [];
    const start = new Date(from);
    const daysIn = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
    return Array.from({ length: daysIn }, (_, i) => {
      const a = new Date(start.getFullYear(), start.getMonth(), i + 1).getTime();
      const b = a + 86400_000;
      const mins = done.filter((s) => s.startAt >= a && s.startAt < b).reduce((x, s) => x + s.minutes, 0);
      return { label: String(i + 1), mins };
    });
  }, [sessions, period, from]);
  const maxMins = Math.max(60, ...bars.map((b) => b.mins));

  return (
    <AdminGate>
      <TopBar back={false} title={t('reports')} right={<IconBtn icon="lock" label="lock" variant="ghost" onClick={() => { lock(); switchTab({ name: 'home' }); }} />} />
      <main className="mx-auto max-w-xl px-4 pt-3 pb-32 space-y-3">
        <Segmented
          value={period}
          onChange={setPeriod}
          options={[
            ['today', t('today')],
            ['thisMonth', t('thisMonth')],
            ['lastMonth', t('lastMonth')],
            ['allTime', t('allTime')],
          ]}
        />

        <div className="grid grid-cols-2 gap-2.5">
          <Kpi label={t('hoursRun')} value={duration(totals.minutes)} className="bg-water-800 text-white" sub="text-water-50/70" />
          <Kpi label={t('revenue')} value={money(totals.billed)} className="bg-field-900 text-white" sub="text-field-100/70" />
          <Kpi label={t('collected')} value={money(totals.paid)} className="bg-white" valueTone="text-field-600" />
          <Kpi label={t('outstanding')} value={money(outstanding)} className="bg-white" valueTone={outstanding > 0 ? 'text-owe-600' : 'text-field-600'} />
        </div>

        {bars.length > 0 && (
          <Card className="p-4">
            <div className="text-[13px] font-extrabold uppercase tracking-[.08em] text-ink-mute mb-3">
              {period === 'allTime' ? t('monthlyHours') : t('dailyHours')}
            </div>
            <div className="flex items-end gap-[3px] h-32" dir="ltr">
              {bars.map((b, i) => (
                <div key={i} className="flex-1 flex flex-col items-center justify-end h-full">
                  <div
                    className={`w-full rounded-t-md ${b.mins ? 'bg-water-500' : 'bg-line'}`}
                    style={{ height: `${Math.max(3, (b.mins / maxMins) * 100)}%` }}
                    title={`${b.label}: ${duration(b.mins)}`}
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-between mt-1.5 text-[11px] font-bold text-ink-mute num" dir="ltr">
              <span>{bars[0].label}</span>
              <span>{bars[Math.floor(bars.length / 2)].label}</span>
              <span>{bars[bars.length - 1].label}</span>
            </div>
          </Card>
        )}

        <SectionTitle>{t('byRate')}</SectionTitle>
        {groups.length === 0 ? (
          <Empty icon="chart">{t('noActivity')}</Empty>
        ) : (
          <Card className="divide-y divide-line/70">
            {groups.map((g) => (
              <div key={g.rate} className="flex items-center gap-3 px-4 py-3.5">
                <span className="rounded-xl bg-wheat-100 px-2.5 py-1.5 text-[15px] font-extrabold num">
                  {money(g.rate)}
                  <span className="text-ink-mute text-xs">{t('perHour')}</span>
                </span>
                <span className="flex-1 text-[15px] font-semibold text-ink-soft num">
                  {duration(g.minutes)} · {g.count} {t('sessionsCount')}
                </span>
                <span className="text-[17px] font-extrabold num">{money(g.amount)}</span>
              </div>
            ))}
          </Card>
        )}

        <SectionTitle>{t('whoOwes')}</SectionTitle>
        {owing.length === 0 ? (
          <Empty icon="check">{t('nobodyOwes')}</Empty>
        ) : (
          <Card className="divide-y divide-line/70">
            {owing.map(({ c, due }) => (
              <div key={c.id} className="flex items-center gap-3 px-3 py-2.5">
                <button type="button" onClick={() => navigate({ name: 'customer', id: c.id })} className="flex flex-1 min-w-0 items-center gap-3 text-start">
                  <Avatar name={c.name} size={40} />
                  <span className="flex-1 min-w-0 text-[17px] font-extrabold truncate">{c.name}</span>
                  <span className="text-[17px] font-extrabold text-owe-600 num">{money(due)}</span>
                </button>
                <IconBtn icon="wallet" label={t('payment')} variant="soft" size={44} onClick={() => sheets.openPayment(c)} />
              </div>
            ))}
          </Card>
        )}
      </main>
    </AdminGate>
  );
}

function Kpi({ label, value, className = '', sub = 'text-ink-mute', valueTone = '' }: { label: string; value: string; className?: string; sub?: string; valueTone?: string }) {
  return (
    <div className={`rounded-3xl p-4 shadow-card ${className}`}>
      <div className={`text-[13px] font-bold ${sub}`}>{label}</div>
      <div className={`mt-1 text-2xl font-extrabold num truncate ${valueTone}`}>{value}</div>
    </div>
  );
}
