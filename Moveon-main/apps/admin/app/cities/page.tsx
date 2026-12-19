const rows = [
  ['Hisar (demo)', true, true, true, false],
  ['Delhi NCR (demo)', true, true, true, false],
];

const Badge = ({ on }: { on: boolean }) => <span className={`badge ${on ? 'on' : 'off'}`}>{on ? 'On' : 'Off'}</span>;

export default function Cities() {
  return (
    <>
      <h2>Cities & category activation</h2>
      <p className="note">Demo rows. Operating rules differ by state/city; Bike Pool stays OFF where not legally permitted. A document upload or badge is never a substitute for legal approval.</p>
      <table>
        <thead><tr><th>City</th><th>Car Pool</th><th>Taxi</th><th>Bus</th><th>Bike Pool</th></tr></thead>
        <tbody>{rows.map(([c, a, b, d, e]) => <tr key={String(c)}><td>{String(c)}</td><td><Badge on={!!a} /></td><td><Badge on={!!b} /></td><td><Badge on={!!d} /></td><td><Badge on={!!e} /></td></tr>)}</tbody>
      </table>
    </>
  );
}
