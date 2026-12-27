import { AnimatePresence, m } from "framer-motion";
import Button from "@/components/ui/Button";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { DURATION_SLOW, DURATION_BASE, EASE_OUT } from "@/lib/motion";
import type { WaterDrink } from "@/lib/waterActions";
import { waterProgress } from "@/lib/waterUnits";
import { cn } from "@/lib/utils";

/** The whole glass is one large hit target. Thin bands also have a
 * corresponding full-size row, and keyboard activation cycles the glass.
 * Legacy totals without individual receipts stay visible as a plain base. */
export default function DrinkGlass({
  drinks,
  total,
  target,
  selected,
  onSelect,
}: {
  drinks: WaterDrink[];
  total: number;
  target: number;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const reduced = useReducedMotion();
  const listed = drinks.reduce((sum, drink) => sum + drink.ml, 0);
  const fill = 100 * waterProgress(total, target);
  const scale = fill / Math.max(1, listed, total);
  let top = fill;
  const layers = [];
  for (const [index, drink] of drinks.entries()) {
    const height = drink.ml * scale;
    top -= height;
    layers.push({ drink, index, height, bottom: Math.max(top, 0) });
  }
  const transition = {
    duration: reduced ? 0 : DURATION_BASE + DURATION_SLOW,
    ease: EASE_OUT,
  };
  return (
    <Button
      variant="ghost"
      className="relative h-[136px] w-[96px] shrink-0 overflow-hidden rounded-t-xl rounded-b-3xl border-2 border-teal/60 bg-teal/5 p-0 hover:bg-teal/10"
      disabled={!drinks.length}
      aria-label="Select drink in glass"
      onClick={(event) => {
        const target = (event.target as Element).closest<HTMLElement>(
          "[data-drink-id]"
        );
        const next =
          (drinks.findIndex((d) => d.id === selected) + 1) % drinks.length;
        const id = target?.dataset.drinkId ?? drinks[next]?.id;
        if (id) onSelect(id);
      }}
    >
      <span
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 bg-teal/25"
        style={{ height: Math.max(0, top) + "%" }}
      />
      <AnimatePresence initial={false}>
        {layers.map(({ drink, index, height, bottom }) => (
          <m.span
            key={drink.id}
            data-drink-id={drink.id}
            aria-hidden="true"
            initial={reduced ? false : { height: "0%", bottom: bottom + "%" }}
            animate={{ height: height + "%", bottom: bottom + "%" }}
            exit={{ height: "0%" }}
            transition={transition}
            className={cn(
              "absolute inset-x-0 border-t border-card/70",
              index % 2 ? "bg-teal/50" : "bg-teal/70",
              selected === drink.id &&
                "bg-teal ring-inset ring-2 ring-foreground"
            )}
          />
        ))}
      </AnimatePresence>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-2 left-2 w-1.5 rounded-full bg-card/40"
      />
    </Button>
  );
}
