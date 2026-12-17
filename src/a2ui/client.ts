import { SurfaceRuntime } from './runtime';

/**
 * One runtime per tab. `ensureRuntimeStarted` is idempotent so React StrictMode's
 * double effect invocation does not open two SSE connections.
 */
export const runtime = new SurfaceRuntime();

let started = false;

export function ensureRuntimeStarted(route = '/todos'): void {
  if (started) return;
  started = true;
  void runtime.start(route);
}

/** Test hook — allows e2e to restart against a fresh backend. */
export function resetRuntimeForTests(): void {
  runtime.dispose();
  started = false;
}
