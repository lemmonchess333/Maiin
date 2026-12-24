import "./MeasuredRun.css";
import type { CSSProperties } from "react";
import { clsx } from "clsx";
import { formatClock } from "@/utils/formatters";
import route from "@/website/home/art/route.svg?no-inline";
import streets800 from "@/website/home/art/streets-800.webp";
import streets1600 from "@/website/home/art/streets-1600.webp";
import { EXAMPLE_RUN as RUN } from "@/website/home/exampleRun";

const FASTEST = Math.min(...RUN.splits.map((split) => split.paceS));

const place = ([x, y]: readonly [number, number]): CSSProperties => ({
  left: `${String(x * 100)}%`,
  top: `${String(y * 100)}%`,
});

/**
 * A finished run as the app shows it: the route shaded by how each stretch
 * compares with the run's own average, what it came to, and its splits.
 * What `/` and `/running` draw until the flight may be shown (`claims.ts`).
 * It belongs on a dark chapter.
 */
export default function MeasuredRun({ className }: { className?: string }) {
  return (
    <figure
      className={clsx(
        "grid gap-x-12 gap-y-8 lg:grid-cols-[1.9fr_1fr] lg:items-center",
        className
      )}
    >
      <div>
        <div
          className="run-map"
          role="img"
          aria-label={`A map of central London. A coral line goes along the south bank, over Waterloo Bridge, through the City and back over Tower Bridge, ${String(RUN.km)} km in all.`}
        >
          <img
            src={streets800}
            srcSet={`${streets800} 800w, ${streets1600} 1600w`}
            sizes="(min-width: 1024px) 800px, 100vw"
            alt=""
            width={1600}
            height={900}
            loading="lazy"
            decoding="async"
          />
          <img src={route} alt="" loading="lazy" decoding="async" />
          <span className="run-map-end" style={place(RUN.start)} />
          <span className="run-map-end" data-finish="" style={place(RUN.end)} />
        </div>
        <div className="site-small mt-3 flex flex-wrap items-center justify-between gap-x-8 gap-y-2 text-muted-foreground">
          <p className="flex items-center gap-2.5">
            Faster
            <span className="flex gap-[3px]" aria-hidden="true">
              {RUN.shades.map((shade) => (
                <i
                  key={shade}
                  className="h-[6px] w-[26px] rounded-full"
                  style={{ background: shade }}
                />
              ))}
            </span>
            Slower
          </p>
          <p>Example run. © OpenMapTiles, data from OpenStreetMap.</p>
        </div>
      </div>
      <figcaption>
        <dl className="grid grid-cols-3 gap-4 tabular-nums lg:gap-6">
          {[
            { what: "Distance", figure: RUN.km.toFixed(2), unit: "km" },
            { what: "Time", figure: formatClock(RUN.seconds), unit: "" },
            { what: "Climb", figure: String(RUN.climbM), unit: "m" },
          ].map(({ what, figure, unit }) => (
            <div key={what}>
              <dt className="text-base text-muted-foreground">{what}</dt>
              <dd className="text-[clamp(22px,7.1vw,28px)] leading-9 font-bold tracking-tight lg:text-[34px] lg:leading-[42px]">
                {figure}
                {unit && (
                  <span className="ml-1 text-lg font-semibold">{unit}</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
        <ol
          className="run-splits mt-6"
          aria-label="Pace, kilometre by kilometre"
        >
          {RUN.splits.map((split) => (
            <li key={split.km}>
              <span className="text-muted-foreground">
                <span className="sr-only">Kilometre </span>
                {split.km}
              </span>
              <i
                aria-hidden="true"
                style={
                  {
                    "--speed": (FASTEST / split.paceS).toFixed(3),
                    "--shade": split.shade,
                  } as CSSProperties
                }
              />
              <span className="text-right font-semibold">
                {formatClock(split.paceS)}
              </span>
            </li>
          ))}
        </ol>
      </figcaption>
    </figure>
  );
}
