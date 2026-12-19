const rules = [
  ['Personal Car Pool', '5% of eligible listed amount'],
  ['Commercial Taxi', '₹20 per completed booked seat'],
  ['Bus', 'Operator-specific (negotiated %, or fixed booking fee) — no universal default'],
  ['Bike Pool', '5% of eligible amount'],
  ['Office Commute', '5% of eligible contribution'],
];

export default function Commissions() {
  return (
    <>
      <h2>Commission settings</h2>
      <p className="note">Overrides by city, vehicle type, operator or campaign. Every change is written to the audit log and never alters already-confirmed bookings (fee snapshot is frozen on the booking). Saving requires a confirmation step.</p>
      <table>
        <thead><tr><th>Category</th><th>Default rule</th></tr></thead>
        <tbody>{rules.map(([c, r]) => <tr key={c}><td>{c}</td><td>{r}</td></tr>)}</tbody>
      </table>
    </>
  );
}
