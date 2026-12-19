const settings = [
  ['Campaign enabled', 'Yes'], ['Reward amount', '₹100'], ['Frequency', 'Once per user, all categories'],
  ['Funded by', 'Platform (marketing expense)'], ['Credited when', 'Payment successful AND journey completed & verified'],
  ['Eligible categories', 'All five (configurable)'], ['Minimum booking value', '₹0 (configurable)'], ['Expiry / budget', 'Configurable'],
];

export default function Cashback() {
  return (
    <>
      <h2>Cashback campaigns</h2>
      <table>
        <thead><tr><th>Setting</th><th>Value</th></tr></thead>
        <tbody>{settings.map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}</tbody>
      </table>
      <p className="note">Ledger view: issued, redeemed, outstanding liability, reversed. Fraud queue: duplicate accounts, self-bookings, suspicious transactions.</p>
    </>
  );
}
