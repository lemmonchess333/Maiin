import type { ReactNode } from "react";

/** The facts of a subscription, a name and a figure a line. A fact the
 *  server did not give is left out rather than guessed. */
export default function PlanSummary({
  rows,
}: {
  rows: readonly (readonly [string, ReactNode] | null)[];
}) {
  return (
    <dl className="account-facts">
      {rows.map(
        (row) =>
          row && (
            <div key={row[0]}>
              <dt>{row[0]}</dt>
              <dd>{row[1]}</dd>
            </div>
          )
      )}
    </dl>
  );
}
