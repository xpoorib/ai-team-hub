/**
 * AI Team Hub — Android shell connect logic.
 *
 * The app is a native Capacitor shell around the SAME backend console:
 * no business logic lives here, only server discovery + health checking.
 * The WebView then loads the hub's own web console (accounts, orchestration,
 * jury — everything identical to the browser).
 */

/** Normalize and validate a user-entered hub server URL. Returns null if invalid. */
export function normalizeServerUrl(raw) {
  if (typeof raw !== 'string') return null;
  let s = raw.trim();
  if (!s) return null;
  // Reject any explicit non-http(s) scheme — never load other schemes in the shell.
  const schemeMatch = s.match(/^([a-z][a-z0-9+.-]*):/i);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') return null;
  } else {
    s = `http://${s}`;
  }
  let url;
  try {
    url = new URL(s);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  // Strip path/query/hash — we only accept an origin (optionally with a path prefix root).
  const origin = `${url.origin}${url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, '')}`;
  return origin;
}

/** Build the health-check URL for a server origin. */
export function healthUrl(origin) {
  return `${origin}/api/v1/health`;
}

/**
 * Check the server is reachable and speaks the hub API.
 * @returns {Promise<{ok: true, version?: string} | {ok: false, error: string}>}
 */
export async function checkHealth(origin, fetchImpl = fetch, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(healthUrl(origin), {
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) return { ok: false, error: `Server responded ${res.status}` };
    const body = await res.json();
    if (!body || typeof body !== 'object' || body.ok !== true) {
      return { ok: false, error: 'Endpoint is not an AI Team Hub server' };
    }
    return { ok: true, version: body.version };
  } catch (e) {
    const msg = e && e.name === 'AbortError' ? 'Timed out' : (e && e.message) || 'Unreachable';
    return { ok: false, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

/** Persisted server URL key (native Preferences on device; localStorage in dev browsers). */
export const SERVER_KEY = 'hub_server_url';

/** Read the saved server URL using the Capacitor bridge when available. */
export async function loadServerUrl() {
  try {
    const plugins = typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins;
    if (plugins && plugins.Preferences) {
      const r = await plugins.Preferences.get({ key: SERVER_KEY });
      return r && r.value ? normalizeServerUrl(r.value) : null;
    }
  } catch {
    /* fall through to localStorage */
  }
  try {
    return typeof localStorage !== 'undefined' ? normalizeServerUrl(localStorage.getItem(SERVER_KEY) || '') : null;
  } catch {
    return null;
  }
}

/** Save the server URL using the Capacitor bridge when available. */
export async function saveServerUrl(origin) {
  try {
    const plugins = typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins;
    if (plugins && plugins.Preferences) {
      await plugins.Preferences.set({ key: SERVER_KEY, value: origin });
      return;
    }
  } catch {
    /* fall through to localStorage */
  }
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(SERVER_KEY, origin);
  } catch {
    /* ignore */
  }
}

/** Clear the saved server URL (used by "change server"). */
export async function clearServerUrl() {
  try {
    const plugins = typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins;
    if (plugins && plugins.Preferences) {
      await plugins.Preferences.remove({ key: SERVER_KEY });
      return;
    }
  } catch {
    /* fall through */
  }
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(SERVER_KEY);
  } catch {
    /* ignore */
  }
}
