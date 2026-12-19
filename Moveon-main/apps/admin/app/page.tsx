'use client';
import { useState } from 'react';

const base = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
type Overview = {
  users: { total: number; activeInWindow: number };
  bookings: { completedJourneys: number; cancelled: number; grossBookingValue: number; platformRevenue: number };
  cashback: { earned: { amount: number }; redeemedInWindow: number };
};
const money = (n: number) => (n / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });

export default function Dashboard() {
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [data, setData] = useState<Overview>();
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
      const result = await fetch(base + '/admin/analytics/overview?days=30', {
        headers: { Authorization: 'Bearer ' + token }, cache: 'no-store',
      });
      if (!result.ok) throw new Error(result.status === 403 ? 'An administrator account is required.' : 'Analytics unavailable.');
      setData(await result.json());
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

  const { users, bookings, cashback } = data;
  const metrics = {
    'Registered users': users.total, 'People booking or publishing': users.activeInWindow,
    'Completed journeys': bookings.completedJourneys, 'Cancellations': bookings.cancelled,
    'Gross booking value': money(bookings.grossBookingValue), 'Platform revenue': money(bookings.platformRevenue),
    'Cashback earned': money(cashback.earned.amount), 'Cashback redeemed': money(cashback.redeemedInWindow),
  };
  return <>
    <h2>Analytics overview</h2>
    <p>Last 30 days · Registered users and earned cashback are all-time totals.</p>
    <div className="grid">{Object.entries(metrics).map(([label, value]) =>
      <div className="card" key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
    <button onClick={() => setData(undefined)}>Sign out</button>
  </>;
}
