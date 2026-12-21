import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { CrashScreen, ErrorBoundary } from './components/CrashScreen';
// Urdu Nastaliq font, bundled with the app so it works offline. Only the Arabic-script
// subset is loaded, so English text and numbers keep the clear system font.
import '@fontsource/manrope/latin-500.css';
import '@fontsource/manrope/latin-700.css';
import '@fontsource/manrope/latin-800.css';
import '@fontsource/noto-nastaliq-urdu/arabic-400.css';
import '@fontsource/noto-nastaliq-urdu/arabic-700.css';
import './index.css';
import { ensureSeed, requestPersistentStorage } from './lib/db';
import { startSyncEngine } from './lib/sync';

// Offline support: the service worker caches the whole app and updates itself quietly.
registerSW({ immediate: true });

const root = ReactDOM.createRoot(document.getElementById('root')!);

void (async () => {
  try {
    await ensureSeed();
  } catch (e: any) {
    // The phone's database could not open (e.g. storage full). Show a clear screen, never a blank one.
    console.error('Startup failed', e);
    root.render(<CrashScreen detail={e?.message ?? String(e)} />);
    return;
  }
  void requestPersistentStorage();
  try {
    startSyncEngine();
  } catch (e) {
    console.error('Cloud sync could not start', e); // the app still works fully on the phone
  }
  root.render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>,
  );
})();
