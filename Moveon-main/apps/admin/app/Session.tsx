'use client';
import { useState } from 'react';

const base = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
import { createContext, useContext, useCallback } from 'react';
type Request = (path: string, body?: unknown) => Promise<any>;
const Session = createContext<Request>(async () => { throw new Error('Please sign in'); });
export const useAdmin = () => useContext(Session);
export default function Gate({ children }: { children: React.ReactNode }) {
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [data, setData] = useState<string>();
  const request = useCallback<Request>(async (path, body) => {
    const res = await fetch(base + (path.startsWith('payments/') ? '/' : '/admin/') + path, {
      method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: { Authorization: 'Bearer ' + data, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) setData(undefined);
    if (!res.ok) throw new Error((await res.json()).message || 'Request failed');
    return res.json();
  }, [data]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function login() {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(base + '/auth/otp/' + (sent ? 'verify' : 'request'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, code }),
      });
      if (!response.ok) throw new Error('Check the phone number or code and retry.');
      if (!sent) return setSent(true);
      const { token } = await response.json();
      let result = await fetch(base + '/admin/analytics/overview?days=30', {
        headers: { Authorization: 'Bearer ' + token }, cache: 'no-store',
      });
      if(result.status===404) result=await fetch(base+'/admin/instant-pricing',{
        headers:{Authorization:'Bearer '+token},cache:'no-store'
      });
      if (!result.ok) throw new Error(result.status === 403 ? 'An administrator account is required.' : 'Analytics unavailable.');
      setData(token);
      setPhone(''); setSent(false);
    } catch (e) { setError(e instanceof Error ? e.message : 'Connection failed'); }
    finally { setBusy(false); setCode(''); }
  }

  if (!base) return <p>Set NEXT_PUBLIC_API_URL to connect the admin dashboard.</p>;
  if (!data) return <form className="card" onSubmit={e => { e.preventDefault(); void login(); }}>
    <h2>Admin sign in</h2>
    <label>Mobile number <input type="tel" required disabled={sent || busy} value={phone} onChange={e => setPhone(e.target.value)} /></label>
    {sent && <label> Verification code <input required autoComplete="one-time-code" pattern="[0-9]{6}" value={code} onChange={e => setCode(e.target.value)} /></label>}
    <button disabled={busy}>{busy ? 'Please wait…' : sent ? 'View analytics' : 'Request code'}</button>
    {sent && <button type="button" disabled={busy} onClick={() => { setSent(false); setCode(''); }}>Start again</button>}
    <p role="alert">{error}</p>
  </form>;


  return <Session.Provider value={request}><button style={{float:'right'}} onClick={() => setData(undefined)}>Sign out</button>{children}</Session.Provider>;
}
