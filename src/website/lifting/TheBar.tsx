import { useState, type CSSProperties } from "react";
import { ArrowRight, Minus, Plus } from "lucide-react";
import { DEFAULT_BAR_KG, platesPerSide } from "@/lib/plateMath";
import { rangeFillPct } from "@/lib/rangeFill";
import SiteLink from "@/website/chrome/SiteLink";
import { PLATES, listed } from "@/website/home/facts";
import { BAR_MAX, BAR_MIN, BAR_STEP } from "@/website/lifting/bar";
import { WARMUPS_BY_KG } from "@/website/lifting/figures";
import { useInBrowser } from "@/website/parts/useInBrowser";
import { sitePage } from "@/website/sitePages";

const LARGEST = 25;

/** Each plate on one side, the one nearest the middle first. */
const sideOf = (kg: number): number[] =>
  (platesPerSide(kg, DEFAULT_BAR_KG)?.perSide ?? []).flatMap(
    ({ plate, count }) => Array.from({ length: count }, () => plate)
  );

/** How tall and how thick a plate is, by its share of a 25 kg one. */
function size(plate: number) {
  const share = plate / LARGEST;
  return {
    "--h": Math.min(1, 0.3 + Math.sqrt(share) * 0.72).toFixed(2),
    "--w": (0.34 + share * 0.66).toFixed(2),
  } as CSSProperties;
}

function End({ plates, side }: { plates: number[]; side: "left" | "right" }) {
  return (
    <span className="bar-end" data-side={side}>
      <i className="bar-collar" />
      {plates.map((plate, i) => (
        <span
          key={`${String(i)}-${String(plate)}`}
          className="bar-plate"
          style={size(plate)}
        >
          {plate >= 5 && <b>{plate}</b>}
        </span>
      ))}
      <i className="bar-sleeve" />
    </span>
  );
}

/** What a warm-up set holds: "15 and 1.25 kg a side". */
function loadOf(kg: number) {
  const plates = sideOf(kg);
  return plates.length === 0
    ? "The bar on its own"
    : `${listed(plates)} kg\u00a0a\u00a0side`;
}

/** Any weight on the bar, its plates and the warm-up sets on the way. */
export default function TheBar() {
  const [kg, setKg] = useState(PLATES.kg);
  const scripted = useInBrowser();
  const plates = sideOf(kg);
  const warmups = WARMUPS_BY_KG[String(kg)] ?? [];
  const step = (by: number) => () =>
    setKg((now) => Math.min(BAR_MAX, Math.max(BAR_MIN, now + by)));
  return (
    <section
      className="dark site-dark site-section"
      aria-labelledby="bar-title"
    >
      <div className="site-container">
        <div className="the-bar-top">
          <div>
            <h2 id="bar-title" className="site-h2">
              What goes on the bar
            </h2>
            <p className="site-lede mt-4 max-w-[30em] text-muted-foreground">
              The plates for each side, and the{" "}
              <span className="whitespace-nowrap">warm-up</span> sets on the way
              to your working weight. Slide to your own.
            </p>
          </div>
          <div className="the-bar-weight">
            <button
              type="button"
              onClick={step(-BAR_STEP)}
              disabled={kg <= BAR_MIN}
              aria-label={`${String(BAR_STEP)} kg less`}
              data-waiting={scripted ? undefined : ""}
            >
              <Minus className="size-6" aria-hidden="true" />
            </button>
            <p className="site-figure">
              {kg} <span>kg</span>
            </p>
            <button
              type="button"
              onClick={step(BAR_STEP)}
              disabled={kg >= BAR_MAX}
              aria-label={`${String(BAR_STEP)} kg more`}
              data-waiting={scripted ? undefined : ""}
            >
              <Plus className="size-6" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="the-bar" aria-hidden="true">
          <End plates={plates} side="left" />
          <i className="bar-shaft" />
          <End plates={plates} side="right" />
        </div>
        <input
          type="range"
          className="bar-slide"
          min={BAR_MIN}
          max={BAR_MAX}
          step={BAR_STEP}
          value={kg}
          onChange={(event) => setKg(Number(event.target.value))}
          aria-label="Weight on the bar"
          aria-valuetext={`${String(kg)} kg: ${loadOf(kg)}`}
          data-waiting={scripted ? undefined : ""}
          style={
            {
              "--at": rangeFillPct(kg, BAR_MIN, BAR_MAX),
            } as CSSProperties
          }
        />
        <div className="the-bar-sets">
          <p className="the-bar-side">
            <b>{loadOf(kg)}</b>{" "}
            <span className="text-muted-foreground">
              {plates.length === 0
                ? `It weighs ${String(DEFAULT_BAR_KG)} kg.`
                : `on a ${String(DEFAULT_BAR_KG)} kg bar`}
            </span>
          </p>
          <ol aria-label={`Warm-up sets before ${String(kg)} kg`}>
            {warmups.map(([weight, reps], i) => (
              <li key={weight}>
                <span className="text-muted-foreground">Warm-up {i + 1}</span>{" "}
                <b>
                  {weight} kg × {reps}
                </b>{" "}
                <span className="text-muted-foreground">{loadOf(weight)}</span>
              </li>
            ))}
            {warmups.length === 0 && (
              <li>
                <span className="text-muted-foreground">Warm-ups</span>{" "}
                <b>None at this weight</b>
              </li>
            )}
          </ol>
        </div>
        <SiteLink to={sitePage("toolPlates").path} className="site-link mt-8">
          Open the plate calculator
          <ArrowRight className="size-[18px]" aria-hidden="true" />
        </SiteLink>
      </div>
    </section>
  );
}
