import "./LoadedBar.css";
import { plateSize } from "@/website/tools/plateSize";

function End({
  perSide,
  largest,
  side,
}: {
  perSide: readonly number[];
  largest: number;
  side: "left" | "right";
}) {
  return (
    <span className="tool-end" data-side={side}>
      <i className="tool-collar" />
      {perSide.map((plate, i) => (
        <span
          key={`${String(i)}-${String(plate)}`}
          className="tool-plate"
          style={plateSize(plate, largest)}
        >
          {plate / largest >= 0.2 && <b>{plate}</b>}
        </span>
      ))}
      <i className="tool-sleeve" />
    </span>
  );
}

/** The whole bar, drawn; a phone shows its right end. */
export default function LoadedBar({
  perSide,
  largest,
}: {
  perSide: readonly number[];
  /** The largest plate in the set, which the others are drawn against. */
  largest: number;
}) {
  return (
    <div className="tool-bar" aria-hidden="true">
      <End perSide={perSide} largest={largest} side="left" />
      <i className="tool-shaft" />
      <End perSide={perSide} largest={largest} side="right" />
    </div>
  );
}
