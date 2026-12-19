const steps = ['Report received', 'Evidence collected', 'Investigating', 'Temporary restriction (if justified)', 'Action taken', 'Appeal window'];

export default function Reports() {
  return (
    <>
      <h2>Reports & disputes</h2>
      <p className="note">Includes passenger reports of suspected commercial activity in Personal Car Pool. Users are never permanently banned on unverified allegations.</p>
      <ol>{steps.map((s) => <li key={s}>{s}</li>)}</ol>
    </>
  );
}
