'use client';
import { useState, useEffect } from 'react';
import { useAdmin } from '../Session';

type Item = {
  id: string;
  bookingId: string;
  payee: string;
  net: string;
  status: string;
  held: boolean;
  completedAt: string;
};
const money = (n: string) =>
  (Number(n) / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });

export default function Settlements() {
  const request = useAdmin();
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  useEffect(() => {
    request('settlements')
      .then(setItems)
      .catch((e) => setMessage(e.message))
      .finally(() => setBusy(false));
  }, [request]);
  async function update(row?: Item) {
    const reference = row
      ? window
          .prompt('Enter the completed bank transfer reference for ' + money(row.net) + ' to ' + row.payee)
          ?.trim()
      : '';
    if (row && !reference) return;
    if (
      !window.confirm(
        row
          ? 'Record this completed transfer? No money will be sent.'
          : 'Release eligible settlements for review?',
      )
    )
      return;
    setBusy(true);
    try {
      const result = row
        ? await request('settlements/pay', { settlementIds: [row.id], reference })
        : await request('settlements/release-due', {});
      setMessage(row ? 'Recorded payout ' + result.payoutId : 'Released ' + result.released + ' settlements');
      setItems(await request('settlements'));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Check the payout record before retrying.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h2>Settlement review</h2>
      <p>
        Up to 100 unpaid settlements. Record transfers only after bank confirmation. Disputes and finance
        reviews block payout recording.
      </p>
      <button disabled={busy} onClick={() => update()}>
        Release eligible settlements
      </button>
      <p role="status">{message || (busy ? 'Loading…' : !items.length ? 'Queue empty' : '')}</p>
      {items.map((r) => (
        <section className="card" key={r.id}>
          <strong>
            {money(r.net)} · {r.held ? 'On hold' : r.status}
          </strong>
          <p>Payee {r.payee}</p>
          <small>
            Booking {r.bookingId} · {new Date(r.completedAt).toLocaleString()}
          </small>
          {r.status === 'AVAILABLE' && !r.held && (
            <button disabled={busy} onClick={() => update(r)}>
              Record completed transfer
            </button>
          )}
        </section>
      ))}
    </>
  );
}
