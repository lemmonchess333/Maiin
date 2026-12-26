/** Mockup only: units, seen on a workout (study 97). */
import type { ReactNode } from "react";
import { ChevronLeft, EyeOff, Play, Ruler } from "lucide-react";
import { BodyWeightIcon, LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import { distanceIn, paceUnitLabel, type DistanceUnit } from "@/lib/distanceUnits";
import { SIGNATURES, type HapticShape } from "@/lib/hapticPatterns";
import { loadIn, type LiftUnit } from "@/lib/liftLoad";
import { paceMinSec } from "@/lib/runLabels";
import { cn } from "@/lib/utils";
import { R } from "./e";
import { Card, StatusBar, Switch } from "./kit";
import { Roll } from "./l";
import { ease, press, spring, TALL, useT } from "./motion";

/* The choice glides, as Your week's outline does. */
function Pick({ options, from, on, s = 1, className, down = 0 }: { options: string[]; from?: number; on: number; s?: number; className?: string; down?: number }) {
  const at = (from ?? on) + (on - (from ?? on)) * s;
  return (
    <span className={cn("relative flex rounded-full bg-muted p-1 track-cut", className)}>
      <span className="absolute inset-y-1 rounded-full bg-foreground" style={{ width: `calc((100% - 8px) / ${options.length})`, left: `calc(4px + (100% - 8px) / ${options.length} * ${at})`, transform: `scale(${1 - 0.05 * down})` }} />
      {options.map((o, i) => (
        <span key={o} className={cn("relative flex min-h-[36px] min-w-0 flex-1 items-center justify-center text-[min(0.9375rem,5.6vw)] font-semibold", Math.abs(at - i) < 0.5 ? "text-background" : "text-muted-foreground")}>
          {o}
        </span>
      ))}
    </span>
  );
}
/* Ours: what a haptic feels like, drawn from the shape the phone plays. */
const FEEL: [string, string, HapticShape, string][] = [
  ["Option picked", "One tick", { events: [{ kind: "tap", at: 0, intensity: 0.45, sharpness: 0.8 }] }, "bg-foreground"],
  ["Set logged", "A knock and its echo", SIGNATURES.setLogged, "bg-lifting"],
  ["Rest over", "Two firm pulses", SIGNATURES.restOver, "bg-lifting"],
  ["New best", "Three taps and a fade", SIGNATURES.newBest, "bg-achievement"],
];
const Beats = ({ shape, hue }: { shape: HapticShape; hue: string }) => (
  <span className="flex h-[28px] items-center gap-[3px]">
    {shape.events.map((e, i, all) => (
      <span key={i} className={cn("rounded-[3px]", hue, e.kind !== "tap" && shape.curve && "opacity-45")} style={{ width: e.kind === "tap" ? 5 : Math.round((e.duration ?? 0) * 100), height: Math.max(8, Math.round(e.intensity * 28)), marginLeft: i ? Math.max(0, Math.round((e.at - all[i - 1].at - (all[i - 1].duration ?? 0.05)) * 100) - 3) : 0 }} />
    ))}
  </span>
);
const load = (u: LiftUnit) => String(loadIn(60, u));
const dist = (u: DistanceUnit) => distanceIn(5000, u).toFixed(2);
function Cell({ name, from, to, unit, s, tone, lit }: { name: string; from: string; to: string; unit: string; s: number; tone: string; lit: number }) {
  return (
    <div className="min-w-max flex-1">
      <p className={cn("text-[0.875rem] font-medium", tone)}>{name}</p>
      <p className="mt-1 flex items-baseline gap-1 text-[1.4375rem] font-bold leading-none tabular-nums">
        {from === to ? to : <Roll from={from} to={to} s={s} />}
        <span className="relative text-[0.9375rem] font-semibold text-muted-foreground">
          {unit}
          <span className={cn("absolute inset-0", tone)} style={{ opacity: lit }}>
            {unit}
          </span>
        </span>
      </p>
    </div>
  );
}
type U = { d: DistanceUnit; l: LiftUnit };
function Page({ was, now, s = 1, h = 852, scroll = 0, lit = 0, tap }: { was?: U; now: U; s?: number; h?: number; scroll?: number; lit?: number; tap?: ReactNode }) {
  const w = was ?? now;
  const dMoved = w.d !== now.d,
    lMoved = w.l !== now.l;
  const L: LiftUnit[] = ["kg", "lbs"],
    D: DistanceUnit[] = ["km", "mi"];
  return (
    <div className="relative w-full overflow-hidden bg-background text-foreground" style={TALL || h < 800 ? { minHeight: h } : { height: h }}>
      <div className="px-4 pb-8 pt-[56px]" style={{ transform: `translateY(${-scroll}px)` }}>
        <span className="chip-edge flex size-[44px] items-center justify-center rounded-full bg-card">
          <ChevronLeft className="size-[22px]" />
        </span>
        <h1 className="mt-3 text-[min(1.9375rem,12.5vw)] font-bold leading-tight">Units & appearance</h1>
        {/* Theirs: the units seen on a workout. Never the person's own weight. */}
        <Card className="relative mt-4 overflow-hidden p-4">
          <span className="absolute inset-0 bg-[radial-gradient(130%_150%_at_85%_0%,hsl(var(--lifting)/.16),transparent_62%)]" />
          <p className="relative text-[0.9375rem] font-semibold">Example workout</p>
          <div className="relative mt-3 flex flex-wrap gap-x-4 gap-y-3">
            <Cell name="Distance" from={dist(w.d)} to={dist(now.d)} unit={now.d} s={dMoved ? s : 1} tone="text-running-strong" lit={dMoved ? lit : 0} />
            <Cell name="Pace" from={paceMinSec(300, w.d)} to={paceMinSec(300, now.d)} unit={paceUnitLabel(now.d)} s={dMoved ? s : 1} tone="text-running-strong" lit={dMoved ? lit : 0} />
            <Cell name="Load" from={load(w.l)} to={load(now.l)} unit={now.l === "kg" ? "kg" : "lb"} s={lMoved ? s : 1} tone="text-lifting-strong" lit={lMoved ? lit : 0} />
          </div>
        </Card>
        <h2 className="mb-2.5 mt-6 text-[1.25rem] font-bold leading-tight">Units</h2>
        <Card className="relative px-3.5 py-0.5">
          <R I={BodyWeightIcon} tone="water" name="Body weight" right={<Pick className="w-[156px]" options={["kg", "lb", "st"]} on={0} />} />
          <R I={LiftIcon} tone="lift" name="Lifting weight" right={<Pick className="w-[124px]" options={["kg", "lb"]} from={L.indexOf(w.l)} on={L.indexOf(now.l)} s={s} />} />
          <R I={RunIcon} tone="run" name="Distance & pace" right={<Pick className="w-[124px]" options={["km", "mi"]} from={D.indexOf(w.d)} on={D.indexOf(now.d)} s={s} />} />
          <R I={Ruler} tone="plain" name="Height" right={<Pick className="w-[124px]" options={["cm", "ft"]} on={0} />} />
          {tap}
        </Card>
        <p className="mt-2.5 px-1 text-[0.875rem] leading-snug text-muted-foreground">Only how figures read. Your sessions stay the same, and spoken cues follow Distance & pace.</p>
        <h2 className="mb-2.5 mt-6 text-[1.25rem] font-bold leading-tight">Appearance</h2>
        <Pick options={["System", "Light", "Dark"]} on={document.documentElement.classList.contains("dark") ? 2 : 1} />
        <Card className="mt-3 px-3.5 py-0.5">
          <R I={EyeOff} tone="plain" name="Hide weight number" sub="Show your trend, not the figure" right={<Switch />} />
        </Card>
        <h2 className="mb-2.5 mt-6 text-[1.25rem] font-bold leading-tight">Haptics</h2>
        <Pick options={["Off", "Key moments", "All"]} on={2} />
        <Card className="mt-3 px-3.5 py-0.5">
          {FEEL.map(([name, words, shape, hue]) => (
            <div key={name} className="flex min-h-[64px] flex-wrap items-center justify-end gap-3 py-2 [&+div]:border-t [&+div]:border-border">
              <div className="min-w-[min(100%,8.5rem)] flex-1">
                <p className="text-[1.0625rem] font-semibold leading-snug">{name}</p>
                <p className="text-[0.875rem] leading-snug text-muted-foreground">{words}</p>
              </div>
              <Beats shape={shape} hue={hue} />
              <span className="chip-edge flex size-[40px] items-center justify-center rounded-full bg-muted">
                <Play className="size-[15px] fill-current" />
              </span>
            </div>
          ))}
        </Card>
        <p className="mt-2.5 px-1 text-[0.875rem] leading-snug text-muted-foreground">Buttons, sets, rests and rewards. Kept on this phone.</p>
      </div>
      {scroll > 0 && <div className="absolute inset-x-0 top-0 h-[60px] bg-gradient-to-b from-background from-80% to-transparent" />}
      <StatusBar />
    </div>
  );
}
const KM: U = { d: "km", l: "kg" };
export const STkm = () => <Page now={KM} />;
export const STmi = () => <Page now={{ d: "mi", l: "kg" }} />;
export const STboth = () => <Page now={{ d: "mi", l: "lbs" }} />;
export const STlow = () => <Page now={KM} scroll={520} />;
export const STsmall = () => <Page now={KM} h={693} />;
/* The moving picture: miles, then pounds, then kilometres again. */
export const STmove = () => {
  const t = useT();
  const steps: [number, U, number][] = [
    [1000, { d: "mi", l: "kg" }, 1],
    [2900, { d: "mi", l: "lbs" }, 0],
    [4800, { d: "km", l: "lbs" }, 1],
    [6600, KM, 0],
  ];
  let was = KM,
    now = KM,
    s = 1,
    lit = 0;
  for (const [ms, u] of steps)
    if (t >= ms) {
      was = now;
      now = u;
      s = spring(t - ms);
      lit = 1 - ease(t - ms - 350, 300);
    }
  const next = steps.find(([ms]) => t >= ms - 120 && t < ms + 260);
  const o = next ? press(t, next[0] - 120, next[0] + 60) : 0;
  const right = next ? (next[1].d === "mi" && next[2] === 1) || (next[1].l === "lbs" && next[2] === 0) : false;
  return (
    <Page
      was={was}
      now={now}
      s={s}
      lit={lit}
      tap={next && <span className="absolute size-[44px] rounded-full bg-foreground/30" style={{ right: 14 + (right ? 31 : 91) - 22, top: 2 + 69 * (next[2] === 1 ? 2.5 : 1.5) - 22, opacity: Math.max(0, o) }} />}
    />
  );
};
