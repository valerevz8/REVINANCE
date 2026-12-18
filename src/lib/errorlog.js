// Client error log: uncaught errors, unhandled promise rejections and screen crashes are written to the
// finance_client_errors table (insert-only for the signed-in user; only the owner can read them in Supabase).
// Without this, a crash on a friend's phone is invisible unless they report it.
// Pure part (dedupe, cap, trimming) is separate from the Supabase wiring so it can be tested.

export const MAX_PER_SESSION = 20;

const clip = (v, n) => (v == null ? null : String(v).slice(0, n));

// Errors that are not ours (browser extensions, cancelled fetches while the page closes, ResizeObserver noise).
const IGNORE = /ResizeObserver loop|Script error\.?$|chrome-extension:|moz-extension:|safari-extension:|AbortError|The user aborted a request|Load failed$|NetworkError when attempting to fetch|Failed to fetch$/i;

export function describeError(err) {
  if (err instanceof Error) return { message: err.message || err.name || 'Error', stack: err.stack || '' };
  if (err && typeof err === 'object') {
    const msg = err.message || err.error_description || err.msg;
    if (msg) return { message: String(msg), stack: err.stack ? String(err.stack) : '' };
    try { return { message: JSON.stringify(err).slice(0, 500), stack: '' }; } catch { return { message: 'Unknown error object', stack: '' }; }
  }
  return { message: String(err), stack: '' };
}

// insert(row) must return a promise; it is called at most MAX_PER_SESSION times per page load, once per distinct error.
export function createErrorLogger(insert, ctx = {}) {
  const seen = new Set();
  let sent = 0;
  return function logError(kind, err, extra) {
    try {
      const { message, stack } = describeError(err);
      if (!message || IGNORE.test(message) || IGNORE.test(stack)) return false;
      const key = `${kind}|${message}|${String(stack).split('\n')[1] || ''}`;
      if (seen.has(key) || sent >= MAX_PER_SESSION) return false;
      seen.add(key); sent++;
      const row = {
        kind: clip(kind, 30),
        message: clip(message, 500),
        stack: clip([stack, extra && extra.componentStack ? `component:${extra.componentStack}` : ''].filter(Boolean).join('\n'), 4000),
        url: clip(ctx.url ? ctx.url() : '', 300),
        app_version: clip(ctx.version || '', 20),
        user_agent: clip(ctx.userAgent ? ctx.userAgent() : '', 300),
      };
      Promise.resolve(insert(row)).catch(() => { /* logging must never break the app */ });
      return true;
    } catch { return false; }
  };
}
