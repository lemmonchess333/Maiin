import type { ReactNode } from "react";

interface FlightHeadProps {
  title: string;
  /** When it was run, for a run that says. */
  when: string | null;
  /** The way out, and what else there is to do. */
  children: ReactNode;
}

/** Dark enough behind the words for white in any light of the day, and then
 *  gone over the sky under them: slowly, and not all at one rate, or the eye
 *  finds a band across a sunset where it stops. */
const SCRIM = `linear-gradient(${[
  "0.55) calc(100% - 92px)",
  "0.47) calc(100% - 74px)",
  "0.29) calc(100% - 50px)",
  "0.11) calc(100% - 24px)",
  "0.03) calc(100% - 9px)",
  "0)",
]
  .map((stop) => `hsl(var(--stage) / ${stop}`)
  .join(", ")})`;

/** The top of a flight: the run's name, and when it was, which is why the
 *  city is in the light it is in. With the largest text the buttons go
 *  under the name rather than leave it a sliver, and on a phone too short
 *  for that too (the dialog is the container `flight`) the date gives way. */
export default function FlightHead({ title, when, children }: FlightHeadProps) {
  return (
    <div
      data-flight-head
      className="pointer-events-none relative z-10 flex flex-wrap items-start justify-end gap-x-[12px] gap-y-[8px] px-[16px] pt-[calc(var(--safe-top)+12px)] pb-[40px] text-stage-foreground"
    >
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -bottom-[52px] -z-10"
        style={{ backgroundImage: SCRIM }}
      />
      <div className="min-w-0 grow basis-[6rem] pt-[3px]">
        <h2 dir="auto" className="line-clamp-2 text-base/[1.25] font-bold">
          {title}
        </h2>
        {when && (
          <p className="text-sm/[1.3] font-medium [@container_flight_(max-height:26.5rem)]:hidden">
            {when}
          </p>
        )}
      </div>
      <div className="pointer-events-auto flex shrink-0 gap-[8px]">
        {children}
      </div>
    </div>
  );
}
