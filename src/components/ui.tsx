import { type ReactNode, type ButtonHTMLAttributes, type InputHTMLAttributes, useEffect } from 'react';
import { Icon } from './Icon';
import { buzz } from '../lib/device';
import { goBack } from '../lib/router';
import { useI18n } from '../lib/i18n';

type Variant = 'primary' | 'danger' | 'water' | 'soft' | 'white' | 'ghost' | 'dark';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-field-600 text-white active:bg-field-700 shadow-[0_6px_16px_-6px_rgba(28,107,64,.6)]',
  danger: 'bg-owe-600 text-white active:bg-owe-700 shadow-[0_6px_16px_-6px_rgba(192,50,42,.6)]',
  water: 'bg-water-500 text-white active:bg-water-600',
  dark: 'bg-ink text-white active:bg-black',
  soft: 'bg-field-50 text-field-700 active:bg-field-100',
  white: 'bg-white text-ink border border-line active:bg-paper',
  ghost: 'bg-transparent text-ink-soft active:bg-black/5',
};

interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  icon?: string;
  size?: 'sm' | 'md' | 'lg';
  block?: boolean;
}

export function Btn({ variant = 'primary', icon, size = 'md', block, className = '', children, onClick, ...rest }: BtnProps) {
  const sizes = {
    sm: 'h-10 px-3.5 text-[15px] rounded-xl gap-1.5',
    md: 'h-12 px-4 text-base rounded-2xl gap-2',
    lg: 'h-16 px-6 text-xl rounded-2xl gap-2.5',
  };
  return (
    <button
      type="button"
      {...rest}
      onClick={(e) => {
        buzz(25);
        onClick?.(e);
      }}
      className={`press inline-flex items-center justify-center font-bold select-none disabled:opacity-40 disabled:pointer-events-none ${sizes[size]} ${VARIANTS[variant]} ${block ? 'w-full' : ''} ${className}`}
    >
      {icon && <Icon name={icon} size={size === 'lg' ? 24 : size === 'sm' ? 18 : 20} />}
      {children && <span className="truncate">{children}</span>}
    </button>
  );
}

export function IconBtn({
  icon,
  label,
  variant = 'white',
  size = 44,
  className = '',
  onClick,
  ...rest
}: { icon: string; label: string; variant?: Variant; size?: number } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      onClick={(e) => {
        buzz(25);
        onClick?.(e);
      }}
      style={{ width: size, height: size }}
      className={`press inline-flex items-center justify-center rounded-full disabled:opacity-35 ${VARIANTS[variant]} ${className}`}
    >
      <Icon name={icon} size={Math.round(size * 0.46)} />
    </button>
  );
}

export function TopBar({ title, back = true, right }: { title: ReactNode; back?: boolean; right?: ReactNode }) {
  const { t } = useI18n();
  return (
    <header className="sticky top-0 z-30 bg-paper/90 backdrop-blur-md border-b border-line/70">
      <div className="mx-auto max-w-xl flex items-center gap-2 px-3 h-16">
        {back && <IconBtn icon="back" label={t('close')} variant="ghost" onClick={goBack} />}
        <h1 className="flex-1 truncate text-xl font-extrabold tracking-tight px-1">{title}</h1>
        {right}
      </div>
    </header>
  );
}

const AVATAR_COLORS = [
  ['#DCEFE3', '#155433'],
  ['#E0F1F6', '#08465A'],
  ['#FBF0D2', '#7A5A10'],
  ['#F6E3DC', '#8A3218'],
  ['#E8E6F7', '#3B3489'],
  ['#E9EFD9', '#4A5A1A'],
];

export function Avatar({ name, size = 48, live = false }: { name: string; size?: number; live?: boolean }) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) | 0;
  const [bg, fg] = AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length];
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center rounded-full font-extrabold"
      style={{ width: size, height: size, background: live ? '#0E8AA8' : bg, color: live ? '#fff' : fg, fontSize: size * 0.36 }}
    >
      {live ? <Icon name="drop" size={size * 0.48} /> : initials}
      {live && <span className="absolute inset-0 rounded-full ring-4 ring-water-400/40 animate-pulse" />}
    </span>
  );
}

/** "Owes Rs 242" / "All clear" / "Advance Rs 100" */
export function BalanceChip({ due, big = false }: { due: number; big?: boolean }) {
  const { t, money } = useI18n();
  const size = big ? 'text-base px-3 py-1.5 whitespace-nowrap' : 'text-[13px] px-2 py-0.5 whitespace-nowrap shrink-0';
  if (due > 0) return <span className={`inline-flex items-center rounded-lg font-bold bg-owe-50 text-owe-600 num ${size}`}>{t('owes', { amount: money(due) })}</span>;
  if (due < 0) return <span className={`inline-flex items-center rounded-lg font-bold bg-adv-50 text-adv-600 num ${size}`}>{t('advance', { amount: money(-due) })}</span>;
  return (
    <span className={`inline-flex items-center gap-1 rounded-lg font-bold bg-field-50 text-field-600 ${size}`}>
      <Icon name="check" size={big ? 16 : 13} stroke={3} />
      {t('clear')}
    </span>
  );
}

export function Sheet({ title, onClose, children }: { title?: ReactNode; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 animate-fade" onClick={onClose}>
      <div
        className="w-full max-w-xl max-h-[94vh] overflow-y-auto rounded-t-[28px] bg-white px-5 pt-3 pb-6 pb-safe shadow-lift animate-rise"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line" />
        {title && (
          <div className="flex items-center gap-2 mb-4">
            <h2 className="flex-1 text-xl font-extrabold tracking-tight">{title}</h2>
            <IconBtn icon="x" label="close" variant="ghost" size={40} onClick={onClose} />
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

export function TextField({ label, hint, error, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string | null }) {
  return (
    <label className="block">
      <span className="flex items-baseline gap-2 mb-1.5 text-[15px] font-bold text-ink-soft">
        {label}
        {hint && <span className="font-medium text-ink-mute text-sm">· {hint}</span>}
      </span>
      <input
        {...rest}
        className={`w-full h-14 rounded-2xl border-2 bg-paper/50 px-4 text-xl font-semibold outline-none transition-colors focus:bg-white focus:border-field-500 ${
          error ? 'border-owe-600' : 'border-line'
        }`}
      />
      {error && <span className="block mt-1.5 text-sm font-bold text-owe-600">{error}</span>}
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-1 rounded-2xl bg-black/[.05] p-1 overflow-x-auto no-scrollbar">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => {
            buzz(15);
            onChange(v);
          }}
          className={`flex-1 whitespace-nowrap rounded-xl px-2 h-10 text-[14px] font-bold transition-colors ${
            value === v ? 'bg-white text-ink shadow-card' : 'text-ink-mute'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Big phone-style number pad: no system keyboard jumping up and down. */
export function Keypad({ value, onChange, max = 9 }: { value: string; onChange: (v: string) => void; max?: number }) {
  const press = (k: string) => {
    buzz(12);
    if (k === 'del') return onChange(value.slice(0, -1));
    const next = (value === '0' ? '' : value) + k;
    if (next.replace(/^0+/, '').length > max) return;
    onChange(next.replace(/^0+(?=\d)/, ''));
  };
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'del'];
  return (
    <div className="grid grid-cols-3 gap-2" dir="ltr">
      {keys.map((k) => (
        <button
          key={k}
          type="button"
          onClick={() => press(k)}
          className="press h-14 rounded-2xl bg-paper text-2xl font-bold text-ink active:bg-line num flex items-center justify-center"
        >
          {k === 'del' ? <Icon name="backspace" size={26} /> : k}
        </button>
      ))}
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-3xl bg-white shadow-card ${className}`}>{children}</div>;
}

export function Empty({ icon = 'user', children }: { icon?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 py-12 px-6 text-center text-ink-mute">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white shadow-card text-ink-mute">
        <Icon name={icon} size={28} />
      </span>
      <p className="text-base font-semibold leading-relaxed max-w-[260px]">{children}</p>
    </div>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between px-1 pt-2 pb-1">
      <h2 className="text-[13px] font-extrabold uppercase tracking-[.08em] text-ink-mute">{children}</h2>
      {right}
    </div>
  );
}
