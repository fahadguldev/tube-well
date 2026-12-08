import { useEffect, useState } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'customer'; id: string }
  | { name: 'reports' }
  | { name: 'settings' };

/**
 * Tiny history-based router. Every screen is a browser history entry,
 * so Android's back button always goes to the previous screen.
 */
const HOME: Route = { name: 'home' };
const VALID = new Set(['home', 'customer', 'reports', 'settings']);
const listeners = new Set<(r: Route) => void>();
const read = (s: any): Route => (s && VALID.has(s.name) ? (s as Route) : HOME);
let current: Route = read(history.state);
if (!VALID.has(history.state?.name)) history.replaceState(HOME, '');

window.addEventListener('popstate', (e) => {
  current = read(e.state);
  listeners.forEach((fn) => fn(current));
  window.scrollTo(0, 0);
});

export function navigate(r: Route) {
  history.pushState(r, '');
  current = r;
  listeners.forEach((fn) => fn(current));
  window.scrollTo(0, 0);
}

/** Bottom-nav tabs replace each other instead of stacking up history. */
export function switchTab(r: Route) {
  if (current.name === r.name) return;
  if (current.name === 'home') return navigate(r);
  if (r.name === 'home') return history.back(); // reports/settings were opened from home
  history.replaceState(r, '');
  current = r;
  listeners.forEach((fn) => fn(current));
  window.scrollTo(0, 0);
}

export function goBack() {
  if (current.name === 'home') return;
  history.back();
}

export function useRoute(): Route {
  const [r, setR] = useState(current);
  useEffect(() => {
    listeners.add(setR);
    return () => {
      listeners.delete(setR);
    };
  }, []);
  return r;
}
