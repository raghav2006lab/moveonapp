import { API_CONFIGURED, API_URL } from '../config';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

let token: string | null = null;
let onUnauthorized: (() => void) | null = null;

export const setToken = (t: string | null) => { token = t; };
/** Called when the server says the login is no longer valid, so the app can send the person back to sign in. */
export const setUnauthorizedHandler = (fn: (() => void) | null) => { onUnauthorized = fn; };

const TIMEOUT_MS = 65000;

function messageFrom(body: unknown, fallback: string): string {
  const m = (body as { message?: unknown } | null)?.message;
  if (typeof m === 'string' && m) return m;
  if (Array.isArray(m) && typeof m[0] === 'string') return m[0];
  return fallback;
}

export async function api<T>(path: string, opts: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown } = {}): Promise<T> {
  if (!API_CONFIGURED) throw new ApiError(0, 'The app is not connected to a server yet.');
  if(!token && /^\/(explore|search|listings\/options)(\?|$)/.test(path)) path='/browse'+path;
  const sessionToken=token;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: opts.method ?? 'GET',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: ctrl.signal,
    });
  } catch {
    throw new ApiError(0, 'No connection. Check your internet and try again.');
  } finally {
    clearTimeout(timer);
  }
  let data: unknown = null;
  try { data = await res.json(); } catch { /* empty or non-JSON body */ }
  if(sessionToken!==token)throw new ApiError(0,'Account changed. Please refresh.');
  if (!res.ok) {
    if (res.status === 401 && token && token===sessionToken && onUnauthorized) onUnauthorized();
    const fallback = res.status === 429 ? 'Too many tries. Please wait a bit.' : res.status >= 500 ? 'Something went wrong on our side. Please try again.' : 'Request failed.';
    throw new ApiError(res.status, messageFrom(data, fallback));
  }
  return data as T;
}
