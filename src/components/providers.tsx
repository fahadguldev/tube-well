import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Btn, Sheet } from './ui';
import { Icon } from './Icon';
import { useI18n } from '../lib/i18n';
import { hashPin, settings } from '../lib/settings';
import { buzz } from '../lib/device';

// ---------------- Toast with action buttons (Undo…) ----------------

export interface ToastAction {
  label: string;
  icon?: string;
  primary?: boolean;
  run: () => void | Promise<void>;
}
interface ToastOpts {
  actions?: ToastAction[];
  tone?: 'ok' | 'bad';
}
const ToastCtx = createContext<(msg: string, opts?: ToastOpts) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<(ToastOpts & { msg: string; key: number }) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const show = useCallback((msg: string, opts: ToastOpts = {}) => {
    clearTimeout(timer.current);
    if (!msg) return setToast(null); // toast('') hides the current one
    setToast({ msg, key: Date.now(), ...opts });
    timer.current = setTimeout(() => setToast(null), opts.actions?.length ? 9000 : 3000);
  }, []);

  return (
    <ToastCtx.Provider value={show}>
      {children}
      {toast && (
        <div key={toast.key} className="fixed inset-x-3 bottom-[88px] z-[60] flex justify-center pointer-events-none">
          <div className="pointer-events-auto w-full max-w-md rounded-2xl bg-ink text-white shadow-lift p-3 animate-pop">
            <div className="flex items-center gap-2.5 px-1">
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${toast.tone === 'bad' ? 'bg-owe-600' : 'bg-field-500'}`}>
                <Icon name={toast.tone === 'bad' ? 'x' : 'check'} size={16} stroke={3} />
              </span>
              <span className="flex-1 text-base font-bold leading-snug num">{toast.msg}</span>
              {toast.actions?.length === 1 && (
                <button
                  type="button"
                  onClick={async () => {
                    buzz(20);
                    const a = toast.actions![0];
                    setToast(null);
                    await a.run();
                  }}
                  className="press h-10 shrink-0 rounded-xl bg-white/15 px-3.5 font-bold text-[15px] inline-flex items-center gap-1.5"
                >
                  {toast.actions[0].icon && <Icon name={toast.actions[0].icon} size={18} />}
                  {toast.actions[0].label}
                </button>
              )}
            </div>
            {(toast.actions?.length ?? 0) > 1 && (
              <div className="flex gap-2 mt-2.5">
                {toast.actions!.map((a) => (
                  <button
                    key={a.label}
                    type="button"
                    onClick={async () => {
                      buzz(20);
                      setToast(null);
                      await a.run();
                    }}
                    className={`press flex-1 h-11 rounded-xl font-bold text-[15px] inline-flex items-center justify-center gap-1.5 ${
                      a.primary ? 'bg-wheat-400 text-ink' : 'bg-white/15 text-white'
                    }`}
                  >
                    {a.icon && <Icon name={a.icon} size={18} />}
                    {a.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </ToastCtx.Provider>
  );
}

// ---------------- Confirm (only for rare, serious actions) ----------------

interface ConfirmOpts {
  message: string;
  yes?: string;
  danger?: boolean;
}
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [state, setState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setState({ ...o, resolve })), []);
  const done = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      {state && (
        <Sheet onClose={() => done(false)}>
          <p className="text-xl font-extrabold text-center leading-snug px-2 pt-2 pb-6">{state.message}</p>
          <div className="grid grid-cols-2 gap-3">
            <Btn variant="white" size="lg" onClick={() => done(false)}>
              {t('no')}
            </Btn>
            <Btn variant={state.danger ? 'danger' : 'primary'} size="lg" onClick={() => done(true)}>
              {state.yes ?? t('yes')}
            </Btn>
          </div>
        </Sheet>
      )}
    </ConfirmCtx.Provider>
  );
}

// ---------------- Admin PIN gate ----------------

const UNLOCK_MS = 15 * 60_000;
const AdminCtx = createContext<{ requireAdmin: () => Promise<boolean>; isUnlocked: () => boolean; lock: () => void }>({
  requireAdmin: async () => false,
  isUnlocked: () => false,
  lock: () => {},
});
export const useAdmin = () => useContext(AdminCtx);

export function AdminProvider({ children }: { children: ReactNode }) {
  const until = useRef(0);
  const [pending, setPending] = useState<((v: boolean) => void) | null>(null);
  const isUnlocked = useCallback(() => Date.now() < until.current, []);

  const requireAdmin = useCallback(() => {
    if (Date.now() < until.current) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => setPending(() => resolve));
  }, []);

  const finish = (ok: boolean) => {
    if (ok) until.current = Date.now() + UNLOCK_MS;
    pending?.(ok);
    setPending(null);
  };

  return (
    <AdminCtx.Provider value={{ requireAdmin, isUnlocked, lock: () => (until.current = 0) }}>
      {children}
      {pending && <PinSheet onDone={finish} />}
    </AdminCtx.Provider>
  );
}

export function PinSheet({ onDone, forceNew = false }: { onDone: (ok: boolean) => void; forceNew?: boolean }) {
  const { t } = useI18n();
  const creating = forceNew || !settings.pinHash;
  const [step, setStep] = useState<'enter' | 'confirm'>('enter');
  const [first, setFirst] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(0);

  const fail = (msg: string) => {
    buzz([70, 50, 70]);
    setError(msg);
    setPin('');
    setShake((s) => s + 1);
  };

  const press = async (d: string) => {
    buzz(12);
    setError(null);
    if (d === 'del') return setPin((p) => p.slice(0, -1));
    const next = (pin + d).slice(0, 4);
    setPin(next);
    if (next.length < 4) return;
    if (!creating) {
      if ((await hashPin(next)) === settings.pinHash) onDone(true);
      else fail(t('wrongPin'));
      return;
    }
    if (step === 'enter') {
      setFirst(next);
      setPin('');
      setStep('confirm');
    } else if (next === first) {
      settings.pinHash = await hashPin(next);
      onDone(true);
    } else {
      setFirst('');
      setStep('enter');
      fail(t('pinMismatch'));
    }
  };

  const title = !creating ? t('enterPin') : step === 'enter' ? t('setPin') : t('confirmPin');
  return (
    <Sheet onClose={() => onDone(false)}>
      <div className="flex flex-col items-center pt-1 pb-2">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-field-50 text-field-600 mb-3">
          <Icon name="lock" size={26} />
        </span>
        <p className="text-xl font-extrabold text-center">{title}</p>
        <div key={shake} className={`flex gap-4 my-5 ${shake ? 'animate-pop' : ''}`} dir="ltr">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={`h-4 w-4 rounded-full transition-colors ${i < pin.length ? 'bg-ink' : 'bg-line'}`} />
          ))}
        </div>
        <p className="h-6 text-sm font-bold text-owe-600">{error}</p>
      </div>
      <div className="grid grid-cols-3 gap-2" dir="ltr">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k, i) =>
          k === '' ? (
            <span key={i} />
          ) : (
            <button
              key={k}
              type="button"
              onClick={() => press(k)}
              className="press h-16 rounded-2xl bg-paper text-2xl font-bold active:bg-line flex items-center justify-center"
            >
              {k === 'del' ? <Icon name="backspace" size={26} /> : k}
            </button>
          ),
        )}
      </div>
    </Sheet>
  );
}
