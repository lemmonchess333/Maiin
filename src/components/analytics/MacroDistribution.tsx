import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import SectionLabel from "@/components/ui/SectionLabel";
import { track as trackHistoryEvent } from "@/lib/historyAnalytics";
import { CHART_TOOLTIP_STYLE, CHART_TOOLTIP_SEPARATOR } from "./chartStyles";
import { percentagesSummingTo100 } from "@/utils/formatters";
import { formatCalories, CALORIE_UNIT } from "@/utils/formatNutrition";
import { useMacroPalette } from "@/hooks/useMacroPalette";
import { useChartEntrance } from "@/hooks/useChartEntrance";

interface MacroDistributionProps {
  protein: number;
  carbs: number;
  fat: number;
  /** Average calories per logged day, for the hole in the middle.
   *
   *  Passed in rather than derived, and the difference is not academic.
   *  `total` below is the Atwater reconstruction of the three gram
   *  figures; this is the mean of each day's own logged `totalCalories`.
   *  They diverge whenever a meal's stored calories disagree with 4/4/9
   *  on its stored macros — barcode, AI and parsed entries carry both
   *  fields independently, and a drink carries calories with no macro at
   *  all. The repo's own capture fixture is such a case: 620 logged
   *  against 606 reconstructed. Deriving here would print one of those
   *  under a ring while the stat card two rows up printed the other. */
  avgCalories: number;
}

type MacroSlice = {
  name: string;
  value: number;
  color: string;
  grams: number;
};

// Average daily macro split as a donut. Reads calories-by-macro, not
// grams-by-macro, because what users care about is "how much of my
// plate is fat vs carbs" — not the absolute gram counts the stat cards
// above already show.
//
// Conversion uses the standard Atwater factors: 4 cal/g protein and
// carbs, 9 cal/g fat. A 30g fat day makes up a bigger share of daily
// energy than a 30g protein day and the donut should reflect that.
export default function MacroDistribution({
  protein,
  carbs,
  fat,
  avgCalories,
}: MacroDistributionProps) {
  const { accent } = useMacroPalette();
  const pCal = protein * 4;
  const cCal = carbs * 4;
  const fCal = fat * 9;
  const total = pCal + cCal + fCal;
  /* The three slices land one after another, once a visit. Recharts' own
     entrance stays off (`isAnimationActive={false}`): it is a
     requestAnimationFrame loop. */
  const entrance = useChartEntrance<HTMLDivElement>("macro-distribution", {
    ready: total > 0,
  });

  if (total === 0) return null;

  const data: MacroSlice[] = [
    {
      name: "Protein",
      value: pCal,
      color: accent.protein,
      grams: protein,
    },
    { name: "Carbs", value: cCal, color: accent.carbs, grams: carbs },
    { name: "Fat", value: fCal, color: accent.fat, grams: fat },
  ];

  // Largest-remainder rounding so the three slices always total
  // exactly 100 — independent Math.round per slice showed 99% or 101%
  // for splits like 33.3/33.3/33.4.
  const percents = percentagesSummingTo100(data.map((d) => d.value));
  const pctByName = new Map(data.map((d, i) => [d.name, percents[i]]));
  const pct = (name: string) => pctByName.get(name) ?? 0;

  return (
    <div className="p-4 rounded-2xl bg-card surface-flat">
      <SectionLabel className="mb-3">Macro distribution</SectionLabel>
      {/* The legend goes under the ring when the two no longer fit side
          by side (larger text): the ring is 6rem, and at double size it
          left the legend too narrow for "29% · 125g". */}
      <div className="flex flex-wrap items-center justify-center gap-4">
        {/* Donut is decorative re: VoiceOver — the legend below it
            already announces the same percentages + grams as text.
            aria-hidden on the chart container prevents the screen
            reader from reading "image" twice. Pair with
            `rootTabIndex={-1}` on Pie so the focusable wrapper
            Recharts injects (default tabIndex=0) doesn't leave a
            tab-stop inside an aria-hidden subtree — that's the
            axe-core aria-hidden-focus violation. */}
        {/* The ring is a drawing, fixed at 96px like the chart inside it,
            so its hole is 56px at any text size. Past 4em of box (above
            1.35x text) the figure no longer fits the hole and is left to
            the Avg calories card above, which shows the same number. */}
        <div
          ref={entrance}
          className="@container size-[96px] shrink-0 relative"
          aria-hidden="true"
        >
          <ResponsiveContainer width="100%" height={96}>
            {/* `accessibilityLayer={false}`, and the `rootTabIndex` below
                is no longer what does the work. Recharts 3 defaults
                `accessibilityLayer` to TRUE, which puts `tabIndex="0"` on
                the chart's own <svg> — inside this `aria-hidden`
                container, that is precisely the axe `aria-hidden-focus`
                violation the comment above says it prevents. The Pie prop
                cannot reach the surface, so the guard had been defeated:
                measured in the browser as
                `svg[tabindex=0] < div.recharts-wrapper < … <
                div.size-24[aria-hidden]`. */}
            <PieChart accessibilityLayer={false}>
              {/* Hist5f S2 + P3: tooltip matches the other two
                  Analytics charts. Shows "Protein: 38% · 120g" on
                  hover/touch — the same info the legend below
                  carries, surfaced at the slice for users reading
                  the donut directly. */}
              <Tooltip
                contentStyle={CHART_TOOLTIP_STYLE}
                separator={CHART_TOOLTIP_SEPARATOR}
                formatter={(_value, _name, item) => {
                  const p = item?.payload as MacroSlice | undefined;
                  if (!p) return ["", ""];
                  return [`${pct(p.name)}% · ${p.grams}g`, p.name] as [
                    string,
                    string,
                  ];
                }}
              />
              <Pie
                data={data}
                dataKey="value"
                innerRadius={28}
                outerRadius={44}
                startAngle={90}
                endAngle={-270}
                stroke="none"
                isAnimationActive={false}
                rootTabIndex={-1}
                /* Hist5f S1 + P4: tap-attempt telemetry. Fires on
                   slice click with the macro name as binKey, and not
                   its share of the calories: a macro share is health
                   data and stays out of analytics. P6 honoured — a
                   slice with value === 0 short-circuits via the falsy
                   guard below (`!e?.value`). */
                onClick={(entry) => {
                  /* The sector's `payload` is this slice's datum, as the
                     tooltip's `item.payload` is above: recharts types it
                     `any` and the sector itself as `PieSectorDataItem`,
                     which no cast to MacroSlice survives from 3.10 on. */
                  const e = entry?.payload as MacroSlice | undefined;
                  if (!e?.value) return;
                  trackHistoryEvent("history_chart_tap_attempted", {
                    chart: "macro",
                    binKey: String(e.name ?? ""),
                  });
                }}
              >
                {data.map((d) => (
                  <Cell key={d.name} fill={d.color} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <div className="absolute inset-0 flex @max-[4em]:hidden flex-col items-center justify-center pointer-events-none">
            {/* The hole held the word "avg" — a label for a figure that
                was not there, the average of nothing in particular. It
                holds the figure now.

                `leading-none` because the hole is 56px across inside a
                96px box, and two lines at default leading touch the ring.

                The unit line stays out of the figure face: Archivo's
                tabular figures align digits and do nothing for letters,
                and the treatment is scoped to numeric displays. */}
            <p className="text-xs font-extrabold font-figure leading-none text-foreground">
              {formatCalories(avgCalories)}
            </p>
            <p className="text-micro leading-none text-muted-foreground mt-0.5">
              {CALORIE_UNIT}/day
            </p>
          </div>
        </div>
        <div className="min-w-[min(100%,10em)] flex-1 space-y-2">
          {data.map((d) => (
            <div
              key={d.name}
              className="flex flex-wrap items-center justify-between gap-x-2 text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="size-2 rounded-full shrink-0"
                  style={{ backgroundColor: d.color }}
                  aria-hidden="true"
                />
                <span className="text-foreground font-medium">{d.name}</span>
              </div>
              <span className="font-mono tabular-nums text-muted-foreground">
                {pct(d.name)}% · {d.grams}g
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
