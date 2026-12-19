'use client';
import { useEffect, useState } from 'react';
import { useAdmin } from './Session';

const categories = ['CAR_POOL', 'TAXI', 'BUS', 'BIKE_POOL', 'OFFICE_COMMUTE'];
const titles = {
  cities: 'City availability',
  cashback: 'Cashback campaigns',
  commissions: 'Commission rules',
};
const money = (value: number) => '₹' + (value / 100).toFixed(2);

export default function Settings({ section }: { section: keyof typeof titles }) {
  const request = useAdmin();
  const [data, setData] = useState<{ rows: any[]; defaults?: Record<string, any> }>();
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [category, setCategory] = useState('CAR_POOL');
  const [fixed, setFixed] = useState(false);
  const path = 'settings/' + section;
  useEffect(() => {
    request(path)
      .then(setData)
      .catch((e) => setFeedback(e.message));
  }, [request, path]);

  async function save(change: object) {
    const reason = window.prompt(
      'Enter the reason for this change, including approval details where applicable.',
    );
    if (!reason || !window.confirm('Apply this change and record it in the audit log?')) return;
    setBusy(true);
    try {
      await request(path, { ...change, reason });
      setFeedback('Saved.');
      setData(await request(path));
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : 'Could not update');
    } finally {
      setBusy(false);
    }
  }
  const flat = category === 'TAXI' || (category === 'BUS' && fixed);
  return (
    <>
      <h2>{titles[section]}</h2>
      <p role="status">{feedback || (!data && 'Loading…')}</p>
      {section !== 'commissions' && (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            void save({ create: true, name: form.get('name'), state: form.get('state') });
          }}
        >
          <input required name="name" placeholder={section === 'cities' ? 'City' : 'Campaign name'} />
          {section === 'cities' && <input required name="state" placeholder="State" />}
          <button disabled={busy}>
            {section === 'cities' ? 'Add city with categories off' : 'Create inactive campaign'}
          </button>
        </form>
      )}
      {section === 'commissions' && (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            void save({
              category,
              fixed,
              operator: form.get('operator'),
              value: Math.round(Number(form.get('rate')) * 100),
            });
          }}
        >
          <h3>Set a new base rule</h3>
          <p>Applies to future bookings. More specific rules take priority.</p>
          <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          {category === 'BUS' && (
            <>
              <input name="operator" required placeholder="Operator UUID" />
              <label>
                <input type="checkbox" checked={fixed} onChange={(e) => setFixed(e.target.checked)} />
                Fixed fee
              </label>
            </>
          )}
          <label>
            {flat ? (category === 'BUS' ? '₹ per booking' : '₹ per seat') : 'Percent'}
            <input
              key={category + flat}
              name="rate"
              required
              type="number"
              min="0"
              step=".01"
              max={flat ? undefined : 100}
            />
          </label>
          <button disabled={busy}>Review rule</button>
          <p>
            Fallback rates ·{' '}
            {Object.entries(data?.defaults ?? {})
              .map(
                ([c, r]) =>
                  c +
                  ' ' +
                  (r.kind === 'PERCENT' ? r.basisPoints / 100 + '%' : money(r.amountPerSeat) + '/seat'),
              )
              .join(' · ')}
          </p>
        </form>
      )}
      {data?.rows.length === 0 && <p>No configured records.</p>}
      {data?.rows.map((r) => (
        <section className="card" key={r.id + r.category + String(r.reward_amount)}>
          {section === 'cities' ? (
            <>
              <b>
                {r.city} · {r.category}
              </b>{' '}
              · {r.active ? (r.enabled ? 'Enabled' : 'Disabled') : 'Inactive city'}
              <button
                disabled={busy || (!r.active && !r.enabled)}
                onClick={() => save({ id: r.id, category: r.category, enabled: !r.enabled })}
              >
                {r.enabled ? 'Disable' : 'Enable'}
              </button>
              <p>{r.legal_note}</p>
            </>
          ) : section === 'cashback' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void save({
                  id: r.id,
                  enabled: f.has('enabled'),
                  reward: Math.round(Number(f.get('reward')) * 100),
                  minimum: Math.round(Number(f.get('minimum')) * 100),
                });
              }}
            >
              <b>{r.name}</b>
              <p>
                Spent {money(r.budget_used)} · Budget{' '}
                {r.budget_total == null ? 'Uncapped' : money(r.budget_total)}
              </p>
              <label>
                <input type="checkbox" name="enabled" defaultChecked={r.enabled} />
                Active
              </label>
              <label>
                Reward ₹
                <input
                  required
                  type="number"
                  min=".01"
                  step=".01"
                  name="reward"
                  defaultValue={r.reward_amount / 100}
                />
              </label>
              <label>
                Minimum ₹
                <input
                  required
                  type="number"
                  min="50"
                  step=".01"
                  name="minimum"
                  defaultValue={r.min_booking_value / 100}
                />
              </label>
              <button disabled={busy}>Review campaign</button>
            </form>
          ) : (
            <>
              <b>
                {r.category} · {r.kind}
              </b>
              <p>
                {r.basis_points == null ? money(r.flat_amount) : r.basis_points / 100 + '%'} ·{' '}
                {[r.city, r.vehicle_type, r.operator_id].filter(Boolean).join(' · ') || 'Base rate'}
              </p>
            </>
          )}
        </section>
      ))}
    </>
  );
}
