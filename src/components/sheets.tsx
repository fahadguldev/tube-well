import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { Avatar, Btn, Keypad, Sheet, TextField } from './ui';
import { Icon } from './Icon';
import { useAdmin, useConfirm, useToast } from './providers';
import { useI18n } from '../lib/i18n';
import { db } from '../lib/db';
import {
  AlreadyRunningError,
  addCustomer,
  addManualSession,
  addPayment,
  cancelStart,
  editPayment,
  editSession,
  setCustomerDeleted,
  setPaymentDeleted,
  setRate,
  setSessionDeleted,
  startSession,
  stopSession,
  switchSession,
  undoStop,
  updateCustomer,
} from '../lib/actions';
import { amountFor, balanceOf, billedMinutes } from '../lib/billing';
import { buzz } from '../lib/device';
import { formatClock, formatTime, fromLocalInput, toDateInput, toLocalInput } from '../lib/format';
import { useCustomerPayments, useCustomerSessions } from '../lib/hooks';
import { goBack } from '../lib/router';
import type { Customer, Payment, Session } from '../lib/types';

// ---------------------------------------------------------------------------
// One place that opens every sheet, so any button anywhere is 1 tap away.
// ---------------------------------------------------------------------------

type Open =
  | { kind: 'payment'; customer: Customer; payment?: Payment; suggest?: number }
  | { kind: 'customer'; customer?: Customer; initialName?: string }
  | { kind: 'session'; customerId: string; session?: Session; rate: number }
  | { kind: 'switch'; running: Session; runningName: string; to: Customer }
  | { kind: 'rate'; current: number }
  | { kind: 'stopped'; session: Session; name: string };

interface SheetsApi {
  openPayment: (customer: Customer, suggest?: number) => void;
  editPaymentSheet: (customer: Customer, payment: Payment) => void;
  openCustomer: (customer?: Customer, initialName?: string) => void;
  openSession: (customerId: string, rate: number, session?: Session) => void;
  openRate: (current: number) => void;
  start: (customer: Customer) => Promise<void>;
  stop: (session: Session, name: string) => Promise<void>;
}

const SheetsCtx = createContext<SheetsApi>(null as unknown as SheetsApi);
export const useSheets = () => useContext(SheetsCtx);

export function SheetsProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const toast = useToast();
  const [open, setOpen] = useState<Open | null>(null);
  const close = useCallback(() => setOpen(null), []);

  const openPayment = useCallback((customer: Customer, suggest?: number) => setOpen({ kind: 'payment', customer, suggest }), []);

  /** START: one tap. Mistake? Undo in the toast. */
  const start = useCallback(
    async (customer: Customer) => {
      try {
        const s = await startSession(customer.id);
        buzz([50, 40, 50]);
        toast(t('started', { name: customer.name }), {
          actions: [{ label: t('undo'), icon: 'undo', run: () => cancelStart(s.id) }],
        });
      } catch (e) {
        if (!(e instanceof AlreadyRunningError)) throw e;
        const other = await db.customers.get(e.session.customerId);
        setOpen({ kind: 'switch', running: e.session, runningName: other?.name ?? '?', to: customer });
      }
    },
    [t, toast],
  );

  /** STOP: one tap. A summary popup says how long the water ran and the bill (payment comes later, from the customer's card). */
  const stop = useCallback(async (session: Session, name: string) => {
    const done = await stopSession(session.id);
    buzz([110]);
    toast(''); // hide a leftover "Started" message so it can't cover the popup
    setOpen({ kind: 'stopped', session: done, name });
  }, [toast]);

  const api = useMemo<SheetsApi>(
    () => ({
      openPayment,
      editPaymentSheet: (customer, payment) => setOpen({ kind: 'payment', customer, payment }),
      openCustomer: (customer, initialName) => setOpen({ kind: 'customer', customer, initialName }),
      openSession: (customerId, rate, session) => setOpen({ kind: 'session', customerId, session, rate }),
      openRate: (current) => setOpen({ kind: 'rate', current }),
      start,
      stop,
    }),
    [openPayment, start, stop],
  );

  return (
    <SheetsCtx.Provider value={api}>
      {children}
      {open?.kind === 'payment' && <PaymentSheet {...open} onClose={close} />}
      {open?.kind === 'customer' && <CustomerSheet customer={open.customer} initialName={open.initialName} onClose={close} onStart={start} />}
      {open?.kind === 'session' && <SessionSheet {...open} onClose={close} />}
      {open?.kind === 'switch' && <SwitchSheet {...open} onClose={close} />}
      {open?.kind === 'rate' && <RateSheet current={open.current} onClose={close} />}
      {open?.kind === 'stopped' && <StoppedSheet session={open.session} name={open.name} onClose={close} />}
    </SheetsCtx.Provider>
  );
}

// ---------------------------------------------------------------------------
// Payment: tap a quick amount → Save. Two taps.
// ---------------------------------------------------------------------------

function PaymentSheet({ customer, payment, suggest, onClose }: { customer: Customer; payment?: Payment; suggest?: number; onClose: () => void }) {
  const { t, money } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const sessions = useCustomerSessions(customer.id) ?? [];
  const payments = useCustomerPayments(customer.id) ?? [];
  const due = balanceOf(sessions, payments).due + (payment ? payment.amount : 0);
  const [amount, setAmount] = useState(payment ? String(payment.amount) : '');
  const [dayOffset, setDayOffset] = useState<0 | 1 | 'pick'>(payment ? 'pick' : 0);
  const [picked, setPicked] = useState(toDateInput(payment?.date ?? Date.now()));
  const [note, setNote] = useState(payment?.note ?? '');
  const [showNote, setShowNote] = useState(!!payment?.note);
  const n = Number(amount) || 0;

  const chips = useMemo(() => {
    const list: [string, number][] = [];
    if (due > 0) list.push([t('fullDue', { amount: money(due) }), due]);
    if (suggest && suggest > 0 && suggest !== due) list.push([money(suggest), suggest]);
    for (const v of [500, 1000, 2000, 5000]) if (v !== due && v !== suggest && list.length < 4) list.push([money(v), v]);
    return list;
  }, [due, suggest, money, t]);

  const dateTs = () => {
    if (payment && dayOffset === 'pick' && picked === toDateInput(payment.date)) return payment.date;
    if (dayOffset === 'pick') {
      const [y, m, d] = picked.split('-').map(Number);
      return new Date(y, m - 1, d, 12).getTime();
    }
    return Date.now() - dayOffset * 86400_000;
  };

  const save = async () => {
    if (n <= 0) return;
    if (payment) {
      await editPayment(payment.id, n, dateTs(), note);
      toast(t('saved'));
    } else {
      const id = await addPayment(customer.id, n, dateTs(), note);
      buzz([40, 30, 40]);
      toast(t('paymentSaved', { amount: money(n), name: customer.name }), {
        actions: [{ label: t('undo'), icon: 'undo', run: () => setPaymentDeleted(id, true) }],
      });
    }
    onClose();
  };

  const remove = async () => {
    if (!payment) return;
    if (!(await confirm({ message: `${t('delete')} ${money(payment.amount)}?`, yes: t('delete'), danger: true }))) return;
    await setPaymentDeleted(payment.id, true);
    toast(t('deleted'), { actions: [{ label: t('undo'), icon: 'undo', run: () => setPaymentDeleted(payment.id, false) }] });
    onClose();
  };

  return (
    <Sheet onClose={onClose}>
      <div className="flex items-center gap-3 mb-4">
        <Avatar name={customer.name} size={44} />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-bold text-ink-mute">{payment ? t('editPayment') : t('payment')}</div>
          <div className="text-xl font-extrabold truncate">{customer.name}</div>
        </div>
        {due > 0 && !payment && (
          <div className="text-end">
            <div className="text-xs font-bold text-ink-mute">{t('balance')}</div>
            <div className="text-lg font-extrabold text-owe-600 num">{money(due)}</div>
          </div>
        )}
      </div>

      <div className="rounded-3xl bg-field-50 px-5 py-4 mb-3 text-center">
        <div className="text-[44px] leading-none font-extrabold num text-field-700" dir="ltr">
          {money(n)}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mb-3">
        {chips.map(([label, v]) => (
          <button
            key={label}
            type="button"
            onClick={() => {
              buzz(15);
              setAmount(String(v));
            }}
            className={`press h-11 px-4 rounded-full border-2 text-[15px] font-bold num ${
              n === v ? 'border-field-600 bg-field-600 text-white' : 'border-line bg-white text-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <Keypad value={amount} onChange={setAmount} />

      <div className="flex flex-wrap items-center gap-2 mt-4">
        {([0, 1] as const).map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => setDayOffset(d)}
            className={`h-10 px-3.5 rounded-xl text-sm font-bold ${dayOffset === d ? 'bg-ink text-white' : 'bg-paper text-ink-soft'}`}
          >
            {d === 0 ? t('dateToday') : t('dateYesterday')}
          </button>
        ))}
        <label className={`h-10 px-3 rounded-xl text-sm font-bold inline-flex items-center gap-1.5 ${dayOffset === 'pick' ? 'bg-ink text-white' : 'bg-paper text-ink-soft'}`}>
          <Icon name="calendar" size={16} />
          {dayOffset === 'pick' ? picked : t('pickDate')}
          <input
            type="date"
            className="sr-only"
            value={picked}
            onChange={(e) => {
              setPicked(e.target.value);
              setDayOffset('pick');
            }}
            onClick={() => setDayOffset('pick')}
          />
        </label>
        {!showNote && (
          <button type="button" onClick={() => setShowNote(true)} className="h-10 px-3 rounded-xl text-sm font-bold bg-paper text-ink-soft ms-auto">
            + {t('addNote')}
          </button>
        )}
      </div>
      {showNote && (
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t('note')}
          className="mt-3 w-full h-12 rounded-xl border-2 border-line px-4 text-lg outline-none focus:border-field-500"
        />
      )}

      <Btn block size="lg" icon="check" className="mt-4" disabled={n <= 0} onClick={save}>
        {n > 0 ? t('savePayment', { amount: money(n) }) : t('amountRequired')}
      </Btn>
      {payment && (
        <Btn block variant="ghost" icon="trash" className="mt-2 text-owe-600" onClick={remove}>
          {t('delete')}
        </Btn>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Add / edit customer. "Save & Start" does both in one tap.
// ---------------------------------------------------------------------------

function CustomerSheet({ customer, initialName, onClose, onStart }: { customer?: Customer; initialName?: string; onClose: () => void; onStart: (c: Customer) => Promise<void> }) {
  const { t } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const [name, setName] = useState(customer?.name ?? initialName ?? '');
  const [phone, setPhone] = useState(customer?.phone ?? '');
  const [error, setError] = useState<string | null>(null);

  const save = async (andStart: boolean) => {
    if (!name.trim()) return setError(t('nameRequired'));
    if (customer) {
      await updateCustomer(customer.id, name, phone);
      toast(t('saved'));
      return onClose();
    }
    const id = await addCustomer(name, phone);
    onClose();
    const c = await db.customers.get(id);
    if (andStart && c) await onStart(c);
    else toast(t('saved'));
  };

  const remove = async () => {
    if (!customer) return;
    if (!(await confirm({ message: t('confirmDeleteCustomer', { name: customer.name }), yes: t('delete'), danger: true }))) return;
    await setCustomerDeleted(customer.id, true);
    onClose();
    goBack();
    toast(t('deleted'), { actions: [{ label: t('undo'), icon: 'undo', run: () => setCustomerDeleted(customer.id, false) }] });
  };

  return (
    <Sheet title={customer ? t('editCustomer') : t('newCustomer')} onClose={onClose}>
      <div className="space-y-4">
        <TextField
          label={t('name')}
          value={name}
          autoFocus
          autoComplete="off"
          enterKeyHint="next"
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
          error={error}
        />
        <TextField
          label={t('phone')}
          hint={t('optional')}
          value={phone}
          type="tel"
          inputMode="tel"
          dir="ltr"
          autoComplete="off"
          onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s-]/g, ''))}
        />
        {customer ? (
          <>
            <Btn block size="lg" icon="check" onClick={() => save(false)}>
              {t('save')}
            </Btn>
            <Btn block variant="ghost" icon="trash" className="text-owe-600" onClick={remove}>
              {t('deleteCustomer')}
            </Btn>
          </>
        ) : (
          <div className="grid grid-cols-[1fr_2fr] gap-3 pt-1">
            <Btn size="lg" variant="white" onClick={() => save(false)}>
              {t('save')}
            </Btn>
            <Btn size="lg" icon="play" onClick={() => save(true)}>
              {t('saveAndStart')}
            </Btn>
          </div>
        )}
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Switch: tube-well is on for A, owner pressed Start on B → one tap hands it over.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// After STOP: "Ahmed Ali · 1 hr 5 min · Rs 542". OK closes; Undo if Stop was a mistake.
// ---------------------------------------------------------------------------

function StoppedSheet({ session, name, onClose }: { session: Session; name: string; onClose: () => void }) {
  const { t, money, duration, lang } = useI18n();
  const sessions = useCustomerSessions(session.customerId) ?? [];
  const payments = useCustomerPayments(session.customerId) ?? [];
  const due = balanceOf(sessions, payments).due;
  const undo = async () => {
    await undoStop(session.id).catch(() => {});
    buzz([50, 40, 50]);
    onClose();
  };
  return (
    <Sheet onClose={onClose}>
      <div className="flex flex-col items-center text-center pt-1">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-field-50 text-field-600">
          <Icon name="check" size={30} stroke={3} />
        </span>
        <p className="mt-3 text-[13px] font-extrabold uppercase tracking-[.1em] text-ink-mute">{t('sessionDone')}</p>
        <p dir="auto" className="mt-1 text-2xl font-extrabold leading-tight rtl:leading-[1.8] max-w-full truncate">
          {name}
        </p>
        <div className="mt-4 grid w-full grid-cols-2 gap-2">
          <div className="rounded-2xl bg-water-50 px-3 py-3">
            <div className="text-[13px] font-bold text-water-600">{t('waterRan')}</div>
            <div className="text-2xl font-extrabold num text-water-800 whitespace-nowrap">{duration(session.minutes)}</div>
          </div>
          <div className="rounded-2xl bg-field-50 px-3 py-3">
            <div className="text-[13px] font-bold text-field-700">{t('billAmount')}</div>
            <div className="text-2xl font-extrabold num text-field-800 whitespace-nowrap">{money(session.amount)}</div>
          </div>
        </div>
        <p className="mt-3 text-[15px] font-semibold text-ink-mute num" dir="auto">
          {formatTime(session.startAt, lang)} → {formatTime(session.endAt ?? Date.now(), lang)} · {money(session.rate)}
          {t('perHour')}
        </p>
        {due > 0 && (
          <p className="mt-2 rounded-xl bg-owe-50 px-3 py-1.5 text-[15px] font-bold text-owe-600 num">{t('totalOwedNow', { amount: money(due) })}</p>
        )}
      </div>
      <div className="mt-5 grid grid-cols-[1fr_2fr] gap-2">
        <Btn variant="white" icon="undo" onClick={undo}>
          {t('undo')}
        </Btn>
        <Btn variant="primary" size="lg" onClick={onClose}>
          {t('ok')}
        </Btn>
      </div>
    </Sheet>
  );
}

function SwitchSheet({ running, runningName, to, onClose }: { running: Session; runningName: string; to: Customer; onClose: () => void }) {
  const { t, money, duration } = useI18n();
  const toast = useToast();
  const go = async () => {
    const { stopped, started } = await switchSession(running.id, to.id);
    buzz([60, 40, 60]);
    onClose();
    toast(`${runningName}: ${duration(stopped.minutes)} · ${money(stopped.amount)} — ${t('switched', { name: to.name })}`, {
      actions: [
        {
          label: t('undo'),
          icon: 'undo',
          run: async () => {
            await cancelStart(started.id);
            await undoStop(stopped.id);
          },
        },
      ],
    });
  };
  return (
    <Sheet onClose={onClose}>
      <div className="flex flex-col items-center text-center pt-1">
        <div className="flex items-center gap-3 mb-4" dir="ltr">
          <Avatar name={runningName} size={52} live />
          <span className="text-water-600">
            <Icon name="swap" size={28} />
          </span>
          <Avatar name={to.name} size={52} />
        </div>
        <p className="text-lg font-extrabold leading-snug">{t('switchTitle', { name: runningName })}</p>
        <p className="text-3xl font-extrabold num text-water-600 mt-1" dir="ltr">
          {formatClock(Date.now() - running.startAt)}
        </p>
      </div>
      <div className="mt-5 space-y-2">
        <Btn block size="lg" variant="water" icon="swap" onClick={go}>
          {t('switchBtn', { from: runningName, to: to.name })}
        </Btn>
        <Btn block variant="ghost" onClick={onClose}>
          {t('cancel')}
        </Btn>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Admin: fix or add a session by hand.
// ---------------------------------------------------------------------------

function SessionSheet({ customerId, session, rate: defaultRate, onClose }: { customerId: string; session?: Session; rate: number; onClose: () => void }) {
  const { t, money, duration } = useI18n();
  const toast = useToast();
  const now = Date.now();
  const [start, setStart] = useState(toLocalInput(session?.startAt ?? now - 3600_000));
  const [end, setEnd] = useState(toLocalInput(session?.endAt ?? now));
  const [rate, setRate] = useState(String(session?.rate ?? defaultRate));
  const [note, setNote] = useState(session?.note ?? '');
  const s = fromLocalInput(start);
  const e = fromLocalInput(end);
  const r = Number(rate) || 0;
  const valid = Number.isFinite(s) && Number.isFinite(e) && e > s;
  const minutes = valid ? billedMinutes(s, e) : 0;

  const save = async () => {
    if (!valid) return;
    if (session) await editSession(session.id, { startAt: s, endAt: e, rate: r, note });
    else await addManualSession(customerId, s, e, r, note);
    toast(t('saved'));
    onClose();
  };
  const remove = async () => {
    if (!session) return;
    await setSessionDeleted(session.id, true);
    toast(t('deleted'), { actions: [{ label: t('undo'), icon: 'undo', run: () => setSessionDeleted(session.id, false) }] });
    onClose();
  };

  return (
    <Sheet title={session ? t('editSession') : t('addSession')} onClose={onClose}>
      <div className="space-y-4">
        <TextField label={t('startTime')} type="datetime-local" dir="ltr" value={start} onChange={(ev) => setStart(ev.target.value)} />
        <TextField label={t('endTime')} type="datetime-local" dir="ltr" value={end} onChange={(ev) => setEnd(ev.target.value)} error={valid ? null : t('endBeforeStart')} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label={t('pricePerHour')} type="number" inputMode="numeric" dir="ltr" value={rate} onChange={(ev) => setRate(ev.target.value)} />
          <TextField label={t('note')} hint={t('optional')} value={note} onChange={(ev) => setNote(ev.target.value)} />
        </div>
        {valid && (
          <div className="flex items-center justify-between rounded-2xl bg-water-50 px-4 py-3 text-water-800 font-extrabold text-lg num">
            <span>{duration(minutes)}</span>
            <span>{money(amountFor(minutes, r))}</span>
          </div>
        )}
        <Btn block size="lg" icon="check" disabled={!valid} onClick={save}>
          {t('save')}
        </Btn>
        {session && (
          <Btn block variant="ghost" icon="trash" className="text-owe-600" onClick={remove}>
            {t('delete')}
          </Btn>
        )}
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Admin: new price per hour.
// ---------------------------------------------------------------------------

function RateSheet({ current, onClose }: { current: number; onClose: () => void }) {
  const { t, money } = useI18n();
  const toast = useToast();
  const [v, setV] = useState('');
  const n = Number(v) || 0;
  const save = async () => {
    if (n <= 0) return;
    await setRate(n);
    toast(t('rateSaved', { amount: money(n) }));
    onClose();
  };
  return (
    <Sheet title={t('newRate')} onClose={onClose}>
      <div className="rounded-3xl bg-wheat-100 px-5 py-4 mb-2 text-center">
        <div className="text-sm font-bold text-wheat-600 line-through num">{money(current)}</div>
        <div className="text-[44px] leading-none font-extrabold num" dir="ltr">
          {money(n)}
          <span className="text-xl text-ink-mute">{t('perHour')}</span>
        </div>
      </div>
      <p className="text-sm font-semibold text-ink-mute text-center mb-3">{t('rateNote')}</p>
      <Keypad value={v} onChange={setV} max={6} />
      <Btn block size="lg" icon="check" className="mt-4" disabled={n <= 0} onClick={save}>
        {t('save')}
      </Btn>
    </Sheet>
  );
}

/** Admin-gated helpers for screens. */
export function useAdminSheets() {
  const sheets = useSheets();
  const { requireAdmin } = useAdmin();
  return {
    editSessionAdmin: async (customerId: string, rate: number, session?: Session) => {
      if (await requireAdmin()) sheets.openSession(customerId, rate, session);
    },
    editPaymentAdmin: async (customer: Customer, payment: Payment) => {
      if (await requireAdmin()) sheets.editPaymentSheet(customer, payment);
    },
    editCustomerAdmin: async (customer: Customer) => {
      if (await requireAdmin()) sheets.openCustomer(customer);
    },
  };
}
