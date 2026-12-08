import { useEffect, useMemo, useState } from 'react';
import { I18nContext, makeT, useI18n, type I18n } from './lib/i18n';
import { settings, type Lang } from './lib/settings';
import { formatDuration, formatMoney } from './lib/format';
import { switchTab, useRoute, type Route } from './lib/router';
import { buzz } from './lib/device';
import { AdminProvider, ConfirmProvider, ToastProvider } from './components/providers';
import { SheetsProvider } from './components/sheets';
import { Icon } from './components/Icon';
import { Home } from './screens/Home';
import { Customer } from './screens/Customer';
import { Reports } from './screens/Reports';
import { Settings } from './screens/Settings';

export default function App() {
  const [lang, setLangState] = useState<Lang>(settings.lang);
  const route = useRoute();

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ur' ? 'rtl' : 'ltr';
  }, [lang]);

  const i18n = useMemo<I18n>(() => {
    const t = makeT(lang);
    const currency = settings.currency;
    return {
      lang,
      t,
      currency,
      setLang: (l) => {
        settings.lang = l;
        setLangState(l);
      },
      money: (n) => formatMoney(n, currency),
      duration: (m) => formatDuration(m, t('hours'), t('minutes')),
    };
  }, [lang]);

  let screen;
  switch (route.name) {
    case 'customer':
      screen = <Customer id={route.id} />;
      break;
    case 'reports':
      screen = <Reports />;
      break;
    case 'settings':
      screen = <Settings />;
      break;
    default:
      screen = <Home />;
  }

  return (
    <I18nContext.Provider value={i18n}>
      <ToastProvider>
        <ConfirmProvider>
          <AdminProvider>
            <SheetsProvider>
              <div className="min-h-screen bg-paper">
                {settings.testMode && (
                  <div className="bg-wheat-400 text-ink text-center text-[13px] font-extrabold tracking-[.1em] py-1">{i18n.t('testModeOn')}</div>
                )}
                {screen}
                {route.name !== 'customer' && <BottomNav route={route} />}
              </div>
            </SheetsProvider>
          </AdminProvider>
        </ConfirmProvider>
      </ToastProvider>
    </I18nContext.Provider>
  );
}

function BottomNav({ route }: { route: Route }) {
  const { t } = useI18n();
  const tabs: [Route, string, string, boolean][] = [
    [{ name: 'home' }, 'home', t('home'), false],
    [{ name: 'reports' }, 'chart', t('reports'), true],
    [{ name: 'settings' }, 'settings', t('settings'), true],
  ];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 bg-white/95 backdrop-blur-md border-t border-line pb-safe">
      <div className="mx-auto max-w-xl grid grid-cols-3 h-[72px]">
        {tabs.map(([r, icon, label, locked]) => {
          const active = route.name === r.name;
          return (
            <button
              key={r.name}
              type="button"
              onClick={() => {
                buzz(15);
                switchTab(r);
              }}
              className="flex flex-col items-center justify-center gap-1"
            >
              <span className={`relative flex h-8 w-16 items-center justify-center rounded-full transition-colors ${active ? 'bg-field-100 text-field-700' : 'text-ink-mute'}`}>
                <Icon name={icon} size={22} />
                {locked && !active && (
                  <span className="absolute -top-0.5 end-3 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-white text-ink-mute">
                    <Icon name="lock" size={10} stroke={3} />
                  </span>
                )}
              </span>
              <span className={`text-[12px] font-extrabold ${active ? 'text-field-700' : 'text-ink-mute'}`}>{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
