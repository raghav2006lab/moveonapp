import { disableAlerts } from '../alerts';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { api, ApiError, setToken, setUnauthorizedHandler } from '../api/client';
import { API_CONFIGURED } from '../config';

type Status = 'loading' | 'signedOut' | 'signedIn';

interface AuthValue {
  status: Status;
  configured: boolean;
  requestOtp: (phone: string) => Promise<void>;
  signIn: (phone: string, code: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const KEY = 'moveon_token';
const Ctx = createContext<AuthValue | null>(null);

function expired(jwt: string): boolean {
  try {
    const part = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const p = JSON.parse(atob(part));
    return typeof p.exp === 'number' && p.exp * 1000 < Date.now();
  } catch {
    return true;
  }
}

/** Same rule as the server: a bare 10-digit number is an Indian mobile number. */
export function phoneForServer(input: string): string {
  const s = input.replace(/[\s\-()]/g, '');
  return /^\d{10}$/.test(s) ? `+91${s}` : s;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');

  const clear = useCallback(async () => {
    setToken(null);
    try { await SecureStore.deleteItemAsync(KEY); } catch { /* nothing stored */ }
    setStatus('signedOut');
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => { void clear(); });
    if (!API_CONFIGURED) { setStatus('signedOut'); return () => setUnauthorizedHandler(null); }
    let alive = true;
    (async () => {
      let saved: string | null = null;
      try { saved = await SecureStore.getItemAsync(KEY); } catch { /* treat as signed out */ }
      if (!alive) return;
      if (saved && !expired(saved)) { setToken(saved); setStatus('signedIn'); } else { await clear(); }
    })();
    return () => { alive = false; setUnauthorizedHandler(null); };
  }, [clear]);

  const value = useMemo<AuthValue>(() => ({
    status,
    configured: API_CONFIGURED,
    requestOtp: async (phone) => { await api('/auth/otp/request', { method: 'POST', body: { phone: phoneForServer(phone) } }); },
    signIn: async (phone, code) => {
      const res = await api<{ token?: string; accessToken?: string }>('/auth/otp/verify', { method: 'POST', body: { phone: phoneForServer(phone), code } });
      const t = res?.token ?? res?.accessToken;
      if (typeof t !== 'string') throw new ApiError(0, 'Sign in did not return a login. Please try again.');
      setToken(t);
      try { await SecureStore.setItemAsync(KEY, t); } catch { /* still signed in for this session */ }
      setStatus('signedIn');
    },
    signOut: async () => { try { await disableAlerts(); } catch { /* Allow offline logout. */ } await clear(); },
  }), [status, clear]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}
