import * as FS from 'expo-file-system';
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

  const clearing=React.useRef(false);
  const generation=React.useRef(0);
  const marker=FS.documentDirectory+'moveon-login-v2';
  const clear = useCallback(async () => {
    if(clearing.current)return;
    clearing.current=true;
    generation.current++;
    setToken(null);
    setStatus('loading');
    reset(n=>n+1);
    promptLogin(false);
    await Promise.allSettled([
      FS.deleteAsync(marker,{idempotent:true}),
      SecureStore.deleteItemAsync(KEY),
      SecureStore.deleteItemAsync('moveon.alerts'),
      stopGPS(),
      (async()=>{
        const draft=await SecureStore.getItemAsync('active_driver_draft');
        if(draft&&/^driver_(preview|application)_[a-f0-9-]+$/i.test(draft))await SecureStore.deleteItemAsync(draft);
        await SecureStore.deleteItemAsync('active_driver_draft');
      })(),
      (async()=>{const {GoogleSignin}=require('@react-native-google-signin/google-signin');await GoogleSignin.signOut()})()
    ]);
    clearing.current=false;
    setStatus('signedOut');
  }, [marker]);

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
        if((await FS.getInfoAsync(marker)).exists)saved = await SecureStore.getItemAsync(KEY);
      } catch {
        if (alive) await clear(); return;
      }
      if (!alive) return;
      if (saved && !expired(saved)) {
        setToken(saved);
        try {await api('/profile')} catch(e){
          if(e instanceof ApiError&&e.status===401)return;
        }
        if(alive&&!clearing.current)setStatus('signedIn');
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
      await FS.writeAsStringAsync(marker,'v2');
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
        const version=generation.current;
        const r = await api<{ token?: string }>('/auth/google', { method: 'POST', body: { idToken } });
        if(version!==generation.current)throw new ApiError(0,'Session changed');
        if (!r.token) return false;
        await accept(r.token);
        return true;
      },
      configured: API_CONFIGURED,
      requestOtp: async (phone) => {
        await api('/auth/otp/request', { method: 'POST', body: { phone: phoneForServer(phone) } });
      },
      signIn: async (phone, code, googleToken) => {
        const version=generation.current;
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
          await Promise.race([
            Promise.allSettled([disableAlerts(),process.env.EXPO_PUBLIC_APP_VARIANT==='driver'
              ? api('/dispatch',{method:'POST',body:{role:'driver',action:'offline'}})
              : Promise.resolve()]),
            new Promise(resolve=>setTimeout(resolve,1800))
          ]);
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
