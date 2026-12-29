import { SurfaceRuntime } from './runtime';

/** One runtime per tab. */
export const runtime = new SurfaceRuntime();

let started = false;

/** Safe to call twice, as React StrictMode does. */
export function ensureRuntimeStarted(): void {
  if (started) return;
  started = true;
  void start();
  window.addEventListener('popstate', () => void runtime.open(window.location.pathname));
}

async function start() {
  let route = window.location.pathname;
  if (route === '/') {
    // `/` has no page of its own: open the first one in the navigation.
    await runtime.loadNav();
    route = runtime.getNav()[0]?.route ?? route;
    window.history.replaceState(null, '', route);
  }
  await runtime.start(route);
}

export async function navigate(route: string): Promise<void> {
  if (route === runtime.route) return;
  window.history.pushState(null, '', route);
  await runtime.open(route);
  window.scrollTo({ top: 0 });
}
