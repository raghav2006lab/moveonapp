'use client';
import { useState } from 'react';

const base = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
type Overview = {
  users: { total: number; activeInWindow: number };
  bookings: { completedJourneys: number; cancelled: number; grossBookingValue: number; platformRevenue: number };
  cashback: { earned: { amount: number }; redeemedInWindow: number };
};
const money = (n: number) => (n / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });

import { useAdmin } from './Session';
import { useEffect } from 'react';
export default function Dashboard() {
  const request = useAdmin();
  const [data,setData] = useState<Overview>();
  const [error,setError] = useState('');
  useEffect(() => { request('analytics/overview?days=30').then(setData).catch(e => setError(e.message)); }, [request]);
  if (!data) return <p>{error || 'Loading analytics…'}</p>;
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

  </>;
}
