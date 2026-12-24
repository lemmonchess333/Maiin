import "./FoodRing.css";
import type { CSSProperties, ReactNode } from "react";
import { clsx } from "clsx";
import { MACRO_ICON, type MacroIconKey } from "@/components/icons/macroIcons";
import type { SiteMacros } from "@/website/data/types";
import { grouped } from "@/website/parts/grouped";

const MACROS: readonly { key: MacroIconKey; name: string }[] = [
  { key: "protein", name: "Protein" },
  { key: "carbs", name: "Carbs" },
  { key: "fat", name: "Fat" },
];

/** The dial's inner marks, every fifth one longer. */
const TICKS = Array.from({ length: 31 }, (_, i) => {
  const at = ((135 + i * 9) * Math.PI) / 180;
  const inner = i % 5 === 0 ? 116 : 122;
  const point = (r: number) =>
    `${(180 + r * Math.cos(at)).toFixed(1)} ${(180 + r * Math.sin(at)).toFixed(1)}`;
  return `M${point(127)}L${point(inner)}`;
}).join("");

const share = (left: number, target: number) =>
  ({
    "--eaten": Math.min(1, Math.max(0, 1 - left / target)).toFixed(3),
  }) as CSSProperties;

/**
 * A day of food against its target, as the app's Food page draws it: what
 * is left in the middle, then protein, carbs and fat. Give it a new `left`
 * and the dial and the bars move to it.
 */
export default function FoodRing({
  target,
  left,
  title,
  className,
}: {
  target: SiteMacros;
  left: SiteMacros;
  /** Over the dial: "Friday". */
  title?: ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx("site-card p-5 md:p-7", className)}>
      {title && <p className="text-base text-muted-foreground">{title}</p>}
      <div className="food-ring-dial" style={share(left.kcal, target.kcal)}>
        <svg viewBox="20 20 320 292" aria-hidden="true">
          <circle
            className="food-ring-track"
            cx="180"
            cy="180"
            r="147"
            pathLength="100"
          />
          <circle
            className="food-ring-fill"
            cx="180"
            cy="180"
            r="147"
            pathLength="100"
          />
          <path className="food-ring-ticks" d={TICKS} />
        </svg>
        <p className="food-ring-middle">
          <b className="site-figure">{grouped(left.kcal)}</b>{" "}
          <span className="mt-1 text-base text-muted-foreground">
            kcal left of {grouped(target.kcal)}
          </span>
        </p>
      </div>
      <ul className="mt-2 grid grid-cols-3 gap-4 md:gap-5">
        {MACROS.map(({ key, name }) => {
          const Icon = MACRO_ICON[key];
          return (
            <li key={key} style={share(left[key], target[key])}>
              <span className="flex items-center gap-1.5 text-base">
                <Icon filled className="size-[16px]" />
                {name}
              </span>
              <span className="block text-base text-muted-foreground">
                <b className="text-xl font-bold text-foreground tabular-nums">
                  {left[key]}g
                </b>{" "}
                left
              </span>
              <span className="food-ring-bar" aria-hidden="true">
                <i />
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
