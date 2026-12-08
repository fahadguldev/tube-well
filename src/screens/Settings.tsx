import { useRef, useState, type ReactNode } from 'react';
import { Btn, Card, IconBtn, SectionTitle, Segmented, TextField, TopBar } from '../components/ui';
import { Icon } from '../components/Icon';
import { PinSheet, useAdmin, useConfirm, useToast } from '../components/providers';
import { useSheets } from '../components/sheets';
import { AdminGate } from './Reports';
import { useI18n } from '../lib/i18n';
import { settings } from '../lib/settings';
import { downloadFile, useInstallPrompt } from '../lib/device';
import { makeCsv, restoreBackup, saveBackup } from '../lib/backup';
import { useBackupReminder } from '../lib/hooks';
import { useRates, useSyncStatus } from '../lib/hooks';
import { rateAt } from '../lib/billing';
import { resetClient, signIn, signOut, signUp, syncNow } from '../lib/sync';
import { formatDate, formatTime } from '../lib/format';
import { switchTab } from '../lib/router';

export function Settings() {
  const { t, lang, setLang, money } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const sheets = useSheets();
  const { lock } = useAdmin();
  const sync = useSyncStatus();
  const rates = useRates() ?? [];
  const [canInstall, install] = useInstallPrompt();
  const backup = useBackupReminder();
  const [currency, setCurrency] = useState(settings.currency);
  const [country, setCountry] = useState(settings.countryCode);
  const [changingPin, setChangingPin] = useState(false);
  const [showCloud, setShowCloud] = useState(false);
  const [url, setUrl] = useState(settings.supabaseUrl);
  const [key, setKey] = useState(settings.supabaseKey);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stamp = new Date().toISOString().slice(0, 10);
  const current = rateAt(rates, Date.now()) ?? 0;

  const [cloudNote, setCloudNote] = useState<string | null>(null);
  const cloudAction = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setCloudError(null);
    setCloudNote(null);
    try {
      if ((await fn()) === 'confirm') return setCloudNote(t('checkEmail', { email }));
      toast(t('saved'));
    } catch (e: any) {
      setCloudError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminGate>
      <TopBar back={false} title={t('settings')} right={<IconBtn icon="lock" label="lock" variant="ghost" onClick={() => { lock(); switchTab({ name: 'home' }); }} />} />
      <main className="mx-auto max-w-xl px-4 pt-3 pb-32 space-y-3">
        {/* Price */}
        <button
          type="button"
          onClick={() => sheets.openRate(current)}
          className="press w-full rounded-3xl bg-wheat-100 p-5 text-start shadow-card flex items-center gap-4"
        >
          <div className="flex-1">
            <div className="text-[13px] font-extrabold uppercase tracking-[.08em] text-wheat-600">{t('pricePerHour')}</div>
            <div className="text-4xl font-extrabold num mt-1">
              {money(current)}
              <span className="text-lg text-ink-mute">{t('perHour')}</span>
            </div>
          </div>
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-ink shadow-card">
            <Icon name="edit" size={22} />
          </span>
        </button>
        {rates.length > 1 && (
          <Card className="px-4 py-3">
            <div className="text-[13px] font-extrabold uppercase tracking-[.08em] text-ink-mute mb-1">{t('rateHistory')}</div>
            {rates.map((r, i) => (
              <div key={r.id} className="flex justify-between py-1.5 text-[15px] num">
                <span className="font-extrabold">{money(r.rate)}</span>
                <span className="font-semibold text-ink-mute">
                  {r.fromAt === 0 ? '—' : formatDate(r.fromAt, lang)} → {i === 0 ? t('untilNow') : formatDate(rates[i - 1].fromAt, lang)}
                </span>
              </div>
            ))}
          </Card>
        )}

        <SectionTitle>{t('language')}</SectionTitle>
        <Segmented value={lang} onChange={setLang} options={[['en', 'English'], ['ur', 'اردو']]} />

        <SectionTitle>{t('settings')}</SectionTitle>
        <Card className="divide-y divide-line/70">
          <Row icon="tag" label={t('currency')}>
            <input
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              onBlur={() => {
                const v = currency.trim() || 'Rs';
                if (v === settings.currency) return setCurrency(v);
                settings.currency = v;
                location.reload();
              }}
              className="w-20 h-10 rounded-xl bg-paper text-center font-extrabold outline-none focus:ring-2 ring-field-500"
              dir="ltr"
            />
          </Row>
          <Row icon="message" label={t('countryCode')}>
            <input
              value={country}
              inputMode="numeric"
              placeholder="92"
              onChange={(e) => setCountry(e.target.value.replace(/\D/g, ''))}
              onBlur={() => {
                settings.countryCode = country;
                toast(t('saved'));
              }}
              className="w-20 h-10 rounded-xl bg-paper text-center font-extrabold outline-none focus:ring-2 ring-field-500"
              dir="ltr"
            />
          </Row>
          <Row icon="key" label={t('changePin')} onClick={() => setChangingPin(true)} />
          {canInstall && <Row icon="install" label={t('install')} onClick={install} />}
        </Card>

        <SectionTitle>{t('backup')}</SectionTitle>
        <Card className="divide-y divide-line/70">
          <Row icon="download" label={t('export')} onClick={async () => downloadFile(`tube-well-${stamp}.csv`, await makeCsv(settings.currency), 'text/csv;charset=utf-8')} />
          <Row
            icon="cloud"
            label={t('backupShare')}
            sub={backup.lastAt ? t('backupLast', { when: `${formatDate(backup.lastAt, lang)} · ${formatTime(backup.lastAt, lang)}` }) : t('backupLastNever')}
            onClick={async () => {
              const r = await saveBackup();
              if (r !== 'cancelled') toast(t(r === 'shared' ? 'backupSaved' : 'backupDownloaded'));
            }}
          />
          <Row icon="upload" label={t('restore')} onClick={() => fileRef.current?.click()} />
        </Card>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json,text/plain,.txt"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              await restoreBackup(JSON.parse(await f.text()));
              toast(t('restoreDone'));
            } catch (err: any) {
              toast(String(err?.message ?? err), { tone: 'bad' });
            }
          }}
        />

        <SectionTitle>{t('cloud')}</SectionTitle>
        <Card className="p-4 space-y-3">
          {sync.email ? (
            <>
              <div className="flex items-center gap-2 font-extrabold text-field-600">
                <Icon name="cloud" size={20} />
                <span className="truncate">{t('signedInAs', { email: sync.email })}</span>
              </div>
              {sync.lastSyncedAt && (
                <p className="text-sm font-semibold text-ink-mute num">
                  {t('lastSync')}: {formatDate(sync.lastSyncedAt, lang)} {formatTime(sync.lastSyncedAt, lang)}
                </p>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Btn variant="water" icon="cloud" disabled={busy} onClick={() => cloudAction(syncNow)}>
                  {t('syncNow')}
                </Btn>
                <Btn variant="white" disabled={busy} onClick={() => cloudAction(signOut)}>
                  {t('signOut')}
                </Btn>
              </div>
            </>
          ) : (
            <>
              {sync.state === 'off' && <p className="text-[15px] font-semibold text-ink-mute">{t('cloudOff')}</p>}
              {sync.state === 'off' || showCloud ? (
                !import.meta.env.VITE_SUPABASE_URL && (
                  <>
                    <TextField label={t('cloudUrl')} value={url} dir="ltr" onChange={(e) => setUrl(e.target.value)} placeholder="https://xxxx.supabase.co" />
                    <TextField label={t('cloudKey')} value={key} dir="ltr" onChange={(e) => setKey(e.target.value)} />
                    <Btn
                      block
                      variant="white"
                      onClick={() => {
                        settings.supabaseUrl = url.trim();
                        settings.supabaseKey = key.trim();
                        resetClient();
                        setShowCloud(false);
                        void syncNow();
                        toast(t('saved'));
                      }}
                    >
                      {t('saveCloud')}
                    </Btn>
                  </>
                )
              ) : null}
              {sync.state !== 'off' && (
                <>
                  <TextField label={t('email')} type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
                  <TextField label={t('password')} type="password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
                  <div className="grid grid-cols-2 gap-2">
                    <Btn disabled={busy} onClick={() => cloudAction(() => signIn(email, password))}>
                      {t('signIn')}
                    </Btn>
                    <Btn variant="white" disabled={busy} onClick={() => cloudAction(() => signUp(email, password))}>
                      {t('signUp')}
                    </Btn>
                  </div>
                </>
              )}
            </>
          )}
          {cloudNote && <p className="rounded-xl bg-water-50 px-3 py-2 text-[15px] font-bold text-water-800 leading-snug rtl:leading-[2]">{cloudNote}</p>}
          {(cloudError || sync.error) && <p className="text-sm font-bold text-owe-600">{cloudError ?? sync.error}</p>}
        </Card>

        <SectionTitle>{t('testMode')}</SectionTitle>
        <Card>
          <Row
            icon="flask"
            label={t('testMode')}
            sub={t('testModeHint')}
            onClick={async () => {
              const next = !settings.testMode;
              if (!(await confirm({ message: `${t('testMode')}: ${next ? 'ON' : 'OFF'}?` }))) return;
              settings.testMode = next;
              location.reload();
            }}
          >
            <span className={`relative inline-flex h-7 w-12 rounded-full transition-colors ${settings.testMode ? 'bg-field-600' : 'bg-line'}`}>
              <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${settings.testMode ? 'start-6' : 'start-1'}`} />
            </span>
          </Row>
        </Card>
      </main>
      {changingPin && (
        <PinSheet
          forceNew
          onDone={(ok) => {
            setChangingPin(false);
            if (ok) toast(t('pinSet'));
          }}
        />
      )}
    </AdminGate>
  );
}

function Row({ icon, label, sub, onClick, children }: { icon: string; label: string; sub?: string; onClick?: () => void; children?: ReactNode }) {
  const inner = (
    <>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-paper text-ink-soft">
        <Icon name={icon} size={20} />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[16px] font-bold">{label}</span>
        {sub && <span className="block text-[13px] font-semibold text-ink-mute">{sub}</span>}
      </span>
      {children ?? (onClick && <Icon name="chevron" size={20} className="text-ink-mute" />)}
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className="w-full flex items-center gap-3 px-4 py-3 text-start active:bg-paper">
      {inner}
    </button>
  ) : (
    <div className="flex items-center gap-3 px-4 py-3">{inner}</div>
  );
}
