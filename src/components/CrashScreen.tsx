import { Component, type ReactNode } from 'react';

/**
 * Safety net so an unexpected error never leaves a blank white screen (which looks like the app
 * crashed). Records live in the phone's database, so they are not affected by a screen error.
 * Text is in English and Urdu because the language setting itself may be what failed to load.
 */
function openHome() {
  try {
    history.replaceState({ name: 'home' }, '');
  } catch {
    /* ignore */
  }
  location.reload();
}

export function CrashScreen({ detail }: { detail?: string }) {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: '#f8fafc', fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ maxWidth: 380, width: '100%', textAlign: 'center' }}>
        <div style={{ fontSize: 44 }}>💧</div>
        <h1 style={{ fontSize: 22, fontWeight: 800, margin: '8px 0 4px', color: '#0f172a' }}>Something went wrong</h1>
        <p dir="rtl" style={{ fontSize: 20, fontWeight: 700, margin: 0, color: '#0f172a' }}>کچھ غلط ہو گیا</p>
        <p style={{ fontSize: 16, color: '#475569', margin: '12px 0 2px' }}>Your records are safe on this phone.</p>
        <p dir="rtl" style={{ fontSize: 16, color: '#475569', margin: 0 }}>آپ کا ریکارڈ فون میں محفوظ ہے۔</p>
        <button
          type="button"
          onClick={openHome}
          style={{ marginTop: 24, width: '100%', height: 56, borderRadius: 18, border: 0, background: '#15803d', color: '#fff', fontSize: 18, fontWeight: 800 }}
        >
          Open home screen · ہوم اسکرین کھولیں
        </button>
        {detail && <p style={{ marginTop: 16, fontSize: 12, color: '#94a3b8', wordBreak: 'break-word' }} dir="ltr">{detail}</p>}
      </div>
    </div>
  );
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    console.error('Screen error', error);
  }
  render() {
    return this.state.error ? <CrashScreen detail={this.state.error.message} /> : this.props.children;
  }
}
