/** Beside a group's heading while the phone is stopping what its rows send:
 *  "On hold", or where they still show. Said once for the group, since every
 *  row in it is held for the same reason. */
export default function HeldNote({
  held,
  children = "On hold",
}: {
  held: boolean;
  children?: string;
}) {
  if (!held) return null;
  return (
    <span className="text-xs font-semibold text-warning-strong">
      {children}
    </span>
  );
}
