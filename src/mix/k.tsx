/** Mockup only: the bar over every tab while a session waits (study 86). */
import type { ReactNode } from "react";
import { LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import { Page, Shell } from "./f";
import { spring, useT } from "./motion";

export type Bar = { sport: "run" | "lift"; title: string; sub: ReactNode; act: string; short?: string; strong?: boolean; live?: boolean; share?: number };
/* The tab bar's own margins, curve and edge, 7 px above it, over a solid
   back. It rises from behind the tabs on a spring and goes back the same way. */
/* Solid, so the page never shows through the words, and the page fades out
   behind it. The verb says where the tap goes. */
export function Dock({ b, up = 1, beat = 0.4, down = 0 }: { b: Bar; up?: number; beat?: number; down?: number }) {
  const I = b.sport === "run" ? RunIcon : LiftIcon;
  const breath = 0.5 - 0.5 * Math.cos(2 * Math.PI * beat);
  return (
    <>
      <div className="absolute inset-x-0 bottom-0 z-10 h-[200px] bg-gradient-to-t from-background from-45% to-transparent" style={{ opacity: Math.min(1, up) }} />
      <div className="absolute inset-x-4 bottom-[87px] z-[15] rounded-full bg-background shadow-[0_10px_26px_-10px_rgb(0_0_0/.5)]" style={{ transform: `translateY(${(1 - up) * 74}px) scale(${0.96 + 0.04 * Math.min(1, up)})`, opacity: Math.min(1, up * 3) }}>
        <div className="bottom-nav-frost relative flex h-[62px] items-center gap-3 overflow-hidden rounded-full pl-2.5 pr-[11px]">
          <span className="relative flex size-[42px] shrink-0 items-center justify-center">
            {b.live && <span className="absolute inset-0 rounded-full bg-running" style={{ transform: `scale(${1 + 0.16 * breath})`, opacity: 0.3 * (1 - breath) }} />}
            <span className={cn("absolute inset-0 rounded-full", b.sport === "run" ? "bg-running/17" : "bg-lifting/17")} />
            <I className={cn("relative size-[22px]", b.sport === "run" ? "text-running-strong" : "text-lifting-strong")} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[16px] font-bold leading-tight">{b.title}</span>
            <span className="mt-0.5 block truncate text-[14px] leading-tight tabular-nums text-muted-foreground">{b.sub}</span>
          </span>
          <span
            className={cn("flex h-[40px] shrink-0 items-center rounded-full px-4 text-[15px] font-semibold", b.strong ? "bg-foreground text-background" : "chip-edge bg-muted text-foreground")}
            style={{ transform: `scale(${1 - down * 0.05})` }}
          >
            {b.short && window.innerWidth < 360 ? b.short : b.act}
          </span>
          {b.share !== undefined && (
            <span className="absolute inset-x-[34px] bottom-[1px] h-[3px] overflow-hidden rounded-full bg-muted-foreground/20">
              <span
                className={cn("block h-full rounded-r-full", b.sport === "run" ? "bg-running" : "bg-[linear-gradient(90deg,#7b72e9,#b9b2ff)]")}
                style={{ width: `${b.share * 100}%` }}
              />
            </span>
          )}
        </div>
      </div>
    </>
  );
}
export const DONE: Bar = { sport: "run", title: "Run finished", sub: "28:20 · not saved", act: "Review & save", short: "Review", strong: true };
const on = (b: Bar) => () => (
  <Shell dock={<Dock b={b} />}>
    <Page />
  </Shell>
);
export const SKdone = on(DONE);
export const SKpaused = on({ sport: "run", title: "Run paused", sub: "18:24", act: "Resume" });
export const SKlive = on({ sport: "run", title: "Run in progress", sub: "18:24", act: "View", live: true, share: 0.61 });
export const SKlift = on({ sport: "lift", title: "Push A", sub: "7/16 sets · 18:24", act: "Resume", share: 0.44 });
/* The moving picture: up from behind the tabs, and back once it is saved. */
export const SKmove = () => {
  const t = useT();
  const up = t < 2900 ? spring(t - 700) : 1 - spring(t - 2900);
  return (
    <Shell dock={up > 0.002 ? <Dock b={DONE} up={up} /> : null}>
      <Page />
    </Shell>
  );
};
/* Scrolled to the end: the last row stands clear of the bar. */
export const SKend = () => (
  <Shell scroll={522} dock={<Dock b={DONE} />}>
    <Page />
  </Shell>
);
/* A run still going: the clock ticks and the icon breathes. */
export const SKtick = () => {
  const t = Math.max(0, useT());
  const s = 24 + Math.floor(t / 1000);
  return (
    <Shell dock={<Dock beat={(t % 1500) / 1500} b={{ sport: "run", title: "Run in progress", sub: `18:${s}`, act: "View", live: true, share: 0.61 + t / 1.8e6 }} />}>
      <Page />
    </Shell>
  );
};
export const SKsmall = () => <div className="[&>div]:!w-full [&>div]:!h-[693px]">{on(DONE)()}</div>;
