const kpis = [
  ['Registered users', '—'], ['Daily active users', '—'], ['Completed journeys', '—'],
  ['Gross booking value', '—'], ['Platform revenue', '—'], ['Cashback issued', '—'],
  ['Cashback liability', '—'], ['Pending settlements', '—'],
];

export default function Overview() {
  return (
    <>
      <h2>Analytics overview</h2>
      <p className="note">Values populate from the API. Platform revenue = platform fees on completed bookings only; cashback is reported separately as marketing expense.</p>
      <div className="grid">
        {kpis.map(([k, v]) => <div className="card" key={k}><small>{k}</small><strong>{v}</strong></div>)}
      </div>
    </>
  );
}
