import "./FreePro.css";

export interface FreeProGroup {
  name: string;
  rows: readonly { what: string; free: string; pro: string }[];
}

/**
 * Free beside Pro, a line at a time, as a real table: its head stays in
 * view, Pro stands on a white column, and a cell is bold only where Pro is
 * different. Three columns fit a 320 px phone with no sideways scroll.
 */
export default function FreePro({
  groups,
  caption,
}: {
  groups: readonly FreeProGroup[];
  /** What the table is, for someone who cannot see its heading. */
  caption: string;
}) {
  return (
    <table className="free-pro">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <td />
          <th scope="col">Free</th>
          <th scope="col">Pro</th>
        </tr>
      </thead>
      {groups.map((group) => (
        <tbody key={group.name}>
          <tr className="free-pro-group">
            <th scope="rowgroup" colSpan={2}>
              {group.name}
            </th>
            <td />
          </tr>
          {group.rows.map((row) => (
            <tr key={row.what}>
              <th scope="row">{row.what}</th>
              <td>{row.free}</td>
              <td data-more={row.free !== row.pro ? "" : undefined}>
                {row.pro}
              </td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}
