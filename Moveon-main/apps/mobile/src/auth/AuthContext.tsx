import {stopGPS} from '../tripLocation';
import { disableAlerts } from '../alerts';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { api, ApiError, setToken, setUnauthorizedHandler } from '../api/client';
import { API_CONFIGURED } from '../config';

type Status = 'loading' | 'signedOut' | 'signedIn';

interface AuthValue {
  status: Status;
  session: number;
  login: boolean;
  promptLogin: (show: boolean) => void;
  google: (idToken: string) => Promise<boolean>;
  configured: boolean;
  requestOtp: (phone: string) => Promise<void>;
  signIn: (phone: string, code: string, googleToken?: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const KEY = 'moveon_token';
const Ctx = createContext<AuthValue | null>(null);

function expired(jwt: string): boolean {
  try {
    const part = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const p = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '=')));
    return typeof p.exp === 'number' && p.exp * 1000 < Date.now();
  } catch {
    return jwt.split('.').length !== 3;
  }
}

/** Same rule as the server: a bare 10-digit number is an Indian mobile number. */
export function phoneForServer(input: string): string {
  const s = input.replace(/[\s\-()]/g, '');
  return /^\d{10}$/.test(s) ? `+91${s}` : s;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, reset] = useState(0);
  const [login, promptLogin] = useState(false);
  const [status, setStatus] = useState<Status>('loading');

  const clear = useCallback(async () => {
    reset((n) => n + 1);
    promptLogin(false);
    setToken(null);
    await stopGPS().catch(()=>{});
    try {
      await SecureStore.deleteItemAsync(KEY);
    } catch {
      /* nothing stored */
    }
    setStatus('signedOut');
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      void clear();
    });
    if (!API_CONFIGURED) {
      setStatus('signedOut');
      return () => setUnauthorizedHandler(null);
    }
    let alive = true;
    (async () => {
      let saved: string | null = null;
      try {
        saved = await SecureStore.getItemAsync(KEY);
      } catch {
        if (alive) setStatus('signedOut'); return;
      }
      if (!alive) return;
      if (saved && !expired(saved)) {
        setToken(saved);
        setStatus('signedIn');
      } else {
        await clear();
      }
    })();
    return () => {
      alive = false;
      setUnauthorizedHandler(null);
    };
  }, [clear]);

  const accept = useCallback(async (t: string) => {
    if (!t) throw new ApiError(0, 'Please try signing in again.');
    setToken(t);
    try {
      await SecureStore.setItemAsync(KEY, t);
    } catch {}
    promptLogin(false);
    setStatus('signedIn');
  }, []);
  const value = useMemo<AuthValue>(
    () => ({
      status,
      login,
      promptLogin,
      session,
      google: async (idToken) => {
        const r = await api<{ token?: string }>('/auth/google', { method: 'POST', body: { idToken } });
        if (!r.token) return false;
        await accept(r.token);
        return true;
      },
      configured: API_CONFIGURED,
      requestOtp: async (phone) => {
        await api('/auth/otp/request', { method: 'POST', body: { phone: phoneForServer(phone) } });
      },
      signIn: async (phone, code, googleToken) => {
        const res = await api<{ token?: string; accessToken?: string }>('/auth/otp/verify', {
          method: 'POST',
          body: { phone: phoneForServer(phone), code, googleToken },
        });
        const t = res?.token ?? res?.accessToken;
        if (typeof t !== 'string') throw new ApiError(0, 'Sign in did not return a login. Please try again.');
        await accept(t);
      },
      signOut: async () => {
        try {
          await disableAlerts();
        } catch {
          /* Allow offline logout. */
        }
        await clear();
      },
    }),
    [status, clear, login, session, accept],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}
