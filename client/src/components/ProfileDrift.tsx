// What changed in the Fellow app since the profile was sent, as the server read it off the machine.
export interface DriftChange {
  label: string;
  was: string;
  now: string;
}

export default function ProfileDrift({ changes }: { changes: DriftChange[] }) {
  return (
    <table className="drift">
      <thead>
        <tr>
          <th scope="col">
            <span className="sr-only">Setting</span>
          </th>
          <th scope="col">At last sync</th>
          <th scope="col">In Fellow now</th>
        </tr>
      </thead>
      <tbody>
        {changes.map((c) => (
          <tr key={c.label}>
            <th scope="row">{c.label}</th>
            <td>{c.was}</td>
            <td>{c.now}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
