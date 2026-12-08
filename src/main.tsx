import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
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

void (async () => {
  await ensureSeed();
  void requestPersistentStorage();
  startSyncEngine();
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
})();
