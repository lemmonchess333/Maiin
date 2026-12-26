/** Mockup only: Progress with only some data (study 93). */
import type { ComponentType, ReactNode } from "react";
import { ArrowRight, ChevronRight, Lock, RotateCw } from "lucide-react";
import AnatomyFigure from "@/components/workout/AnatomyFigure";
import { StoryTimes } from "@/components/analytics/StoryPictures";
import { BodyWeightIcon, FoodIcon, LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import { regionStates, sessionLooks } from "@/lib/muscleMapRegions";
import { cn } from "@/lib/utils";
import { Card, Disc, Seg, StatusBar, TabBar, type Tone } from "./kit";
import { ease, TALL, useT } from "./motion";

type State = "wait" | "ok" | "fail" | "slow";
const MAIN = ["Chest", "FrontDelts", "Quads", "Lats", "Hamstrings", "Calves"];
const HELP = ["Triceps", "SideDelts", "Glutes", "UpperBack", "Abs"];
const LIT = regionStates(sessionLooks([...MAIN.map((muscle) => ({ muscle, main: 1, helping: 0 })), ...HELP.map((muscle) => ({ muscle, main: 0, helping: 1 }))] as never));
const NOTHING = new Map();
const Grey = ({ className }: { className?: string }) => <span className={cn("block rounded-full bg-foreground/10", className)} />;
const line = (v: number[]) => v.map((y, i) => `${i ? "L" : "M"}${((i * 33) / (v.length - 1) + 2).toFixed(1)} ${(22 - y * 0.2).toFixed(1)}`).join("");

type R = { name: string; I: ComponentType<{ className?: string }>; tone: Tone; hue: string; say: string; n: string; unit: string; line: number[]; what: string };
/* Each line draws what its row's words say: hard sets a week, easy pace (faster
   is higher), body weight, and calories a day. */
const ROWS: R[] = [
  { name: "Lifting", I: LiftIcon, tone: "lift", hue: "var(--lifting)", say: "9 of 13 muscles on\u00a0target", n: "3", unit: "bests", line: [22, 34, 30, 52, 46, 70, 66, 92], what: "workouts" },
  { name: "Running", I: RunIcon, tone: "run", hue: "var(--running)", say: "Easy pace 7\u00a0s/km faster", n: "48:33", unit: "10K", line: [16, 30, 22, 44, 40, 62, 74, 88], what: "runs" },
  { name: "Body", I: BodyWeightIcon, tone: "water", hue: "var(--teal)", say: "Down 1.1\u00a0kg since 27\u00a0Nov", n: "82.3", unit: "kg", line: [100, 92, 95, 74, 62, 66, 40, 22], what: "weigh-ins" },
  { name: "Food", I: FoodIcon, tone: "food", hue: "var(--nutrition)", say: "165\u00a0g protein a\u00a0day", n: "2,253", unit: "kcal", line: [40, 90, 30, 74, 52, 96, 34, 70, 48, 88], what: "meals" },
];
function Line({ r, st, s = 1 }: { r: R; st: State; s?: number }) {
  return (
    <div className="@container [&+div]:border-t [&+div]:border-border">
      <div className="flex min-h-[67px] items-center gap-2.5 py-2">
        <Disc tone={r.tone} I={r.I} className="size-[40px] [&>svg]:size-[21px]" />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1">
          <div className="min-w-[min(100%,7.4rem)] flex-1">
            <p className="text-[1.0625rem] font-semibold leading-snug">{r.name}</p>
            {st === "wait" ? (
              <Grey className="mb-[3px] mt-1.5 h-[11px] w-[120px]" />
            ) : (
              <p className="text-pretty text-[0.875rem] leading-snug text-muted-foreground" style={{ opacity: s }}>
                {st === "ok" ? r.say : st === "fail" ? `Couldn’t load your ${r.what}` : "Taking longer than usual"}
              </p>
            )}
          </div>
          {st === "ok" && (
            <span className="ml-auto flex items-center gap-1.5" style={{ opacity: s }}>
              <svg width="37" height="24" fill="none" className="shrink-0 @max-[20.5rem]:hidden">
                <path d={line(r.line)} stroke={`hsl(${r.hue})`} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="min-w-[60px] text-right text-[1.1875rem] font-bold tabular-nums">
                {r.n} <span className="-ml-0.5 text-[0.875rem] font-medium text-muted-foreground">{r.unit}</span>
              </span>
            </span>
          )}
          {st === "wait" && <Grey className="ml-auto h-[18px] w-[70px]" />}
          {(st === "fail" || st === "slow") && (
            <span className="chip-edge ml-auto flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-muted px-2.5 text-[0.875rem] font-semibold">
              <RotateCw className="size-[14px] shrink-0" /> {st === "fail" ? "Try again" : "Reload"}
            </span>
          )}
        </div>
        <ChevronRight className="size-[18px] shrink-0 text-muted-foreground" />
      </div>
    </div>
  );
}
type All = { lift: State; run: State; body: State; food: State };
const OK: All = { lift: "ok", run: "ok", body: "ok", food: "ok" };
const L = ({ children }: { children: ReactNode }) => <span className="text-lifting-strong">{children}</span>;
const C = ({ children }: { children: ReactNode }) => <span className="text-running-strong">{children}</span>;
/* What the page can truthfully open with, from what has loaded. */
const SAY = {
  both: [<>You’re <L>stronger</L> and <C>faster</C> this month</>, "9 of 14 lifts went up in the last 4 weeks. Your easy runs got faster."],
  lift: [<>You’re getting <L>stronger</L> this month</>, "9 of 14 lifts went up in the last 4 weeks."],
  run: [<>Your easy pace has <C>improved</C></>, "7 easy runs in 4 weeks, against 6 in the 4 before."],
  none: ["Your training this month", ""],
} as const;
type Kind = keyof typeof SAY;
const PACES = [362, 355, 360, 351, 358, 356, 353, 356, 349, 352, 347, 350, 343].map((seconds, i) => ({ date: `2026-${i < 6 ? "11" : "12"}-${String(i < 6 ? 3 + i * 4 : i * 2 + 1).padStart(2, "0")}`, seconds, now: i > 5 }));
function Body({ lit, s }: { lit: boolean; s: number }) {
  return (
    <div className="relative mt-1 flex h-[206px] justify-center gap-10">
      {/* A very soft lilac light, there only once the muscles are. */}
      {lit && <span className="absolute left-1/2 top-1/2 h-[290px] w-[330px] max-w-full -translate-x-1/2 -translate-y-1/2 bg-[radial-gradient(closest-side,hsl(var(--lifting)/.26),hsl(var(--lifting)/.1)_55%,transparent)]" style={{ opacity: s }} />}
      {(["front", "back"] as const).map((side) => (
        <span key={side} className="relative">
          <AnatomyFigure side={side} muscles={NOTHING} className="h-[206px] w-auto" />
          {lit && (
            <span className="absolute inset-0" style={{ opacity: s }}>
              <AnatomyFigure side={side} muscles={LIT} className="h-[206px] w-auto" />
            </span>
          )}
        </span>
      ))}
    </div>
  );
}
function Page({ st = OK, fade = {}, h = 852, scroll = 0, below }: { st?: All; fade?: Partial<Record<"story" | keyof All, number>>; h?: number; scroll?: number; below?: ReactNode }) {
  // The headline speaks for lifts and runs together, so it waits for both, and for nothing else.
  const told = st.lift !== "wait" && st.run !== "wait";
  const kind: Kind = st.lift === "ok" ? (st.run === "ok" ? "both" : "lift") : st.run === "ok" ? "run" : "none";
  const s = fade.story ?? 1;
  const f = [fade.lift, fade.run, fade.body, fade.food];
  const v = [st.lift, st.run, st.body, st.food];
  return (
    <div className="relative w-full overflow-hidden bg-background text-foreground" style={TALL ? { minHeight: h, paddingBottom: 100 } : { height: h }}>
      <div className="px-4 pt-[56px]" style={{ transform: `translateY(${-scroll}px)` }}>
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4">
          <h1 className="text-[2rem] font-bold">Progress</h1>
          <span className="text-[1rem] font-semibold">All sessions</span>
        </div>
        <Seg small className="mt-2" options={["Overview", "Bests"]} on={0} />
        <div className={cn("relative mt-3", (!told || kind === "both") && "min-h-[112px]")}>
          {told && (
            <div style={{ opacity: s }}>
              <h2 className="text-[1.8125rem] font-bold leading-[1.08]">{SAY[kind][0]}</h2>
              {SAY[kind][1] && <p className="mt-1.5 text-[0.9375rem] leading-snug text-muted-foreground">{SAY[kind][1]}</p>}
            </div>
          )}
          {(!told || s < 1) && (
            <div className="absolute inset-0 pt-1.5" style={{ opacity: told ? 1 - s : 1 }}>
              <Grey className="h-[22px] w-[300px]" />
              <Grey className="mt-[10px] h-[22px] w-[190px]" />
              <Grey className="mt-4 h-[12px] w-[330px]" />
            </div>
          )}
        </div>
        {kind === "run" && told ? (
          <div className="mt-3">
            <StoryTimes picture={{ kind: "times", measure: "pace", points: PACES, before: 357, now: 350 }} unit="km" />
          </div>
        ) : (
          (kind !== "none" || !told) && <Body lit={told} s={s} />
        )}
        <div className="relative mt-2">
          {ROWS.map((r, i) => (
            <Line key={r.name} r={r} st={v[i]} s={f[i]} />
          ))}
        </div>
        {below}
      </div>
      {scroll > 0 && <div className="absolute inset-x-0 top-0 h-[58px] bg-gradient-to-b from-background from-80% to-transparent" />}
      <StatusBar />
      <TabBar active={4} />
    </div>
  );
}
/* The lifts that went up, and the pace only when the runs are in. */
const Before = ({ runs = true }: { runs?: boolean }) => (
  <>
    <h2 className="mb-1 mt-6 text-[1.25rem] font-bold">What went up</h2>
    {(
      [
        ["Bench Press", "6 reps · since 23 November", "80", "82.5", "kg"],
        ["Deadlift", "5 reps · since 25 November", "137.5", "145", "kg"],
        runs ? ["Easy pace", "Average over 4 weeks", "5:57", "5:50", "/km"] : ["Overhead Press", "6 reps · since 24 November", "47.5", "50", "kg"],
      ] as const
    ).map(([a, b, c, d, u]) => (
      <div key={a} className="flex min-h-[64px] items-center gap-2.5 py-2 [&+div]:border-t [&+div]:border-border">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <div className="min-w-[min(100%,9rem)] flex-1">
            <p className="text-[1.0625rem] font-semibold leading-snug">{a}</p>
            <p className="text-[0.875rem] text-muted-foreground">{b}</p>
          </div>
          <span className="ml-auto flex items-center gap-1.5 whitespace-nowrap text-[1rem] text-muted-foreground">
            {c} <ArrowRight className="size-4" />
            <b className="text-[1.1875rem] text-foreground">
              {d} <span className="-ml-0.5 text-[0.875rem] font-medium text-muted-foreground">{u}</span>
            </b>
          </span>
        </div>
        <ChevronRight className="size-[18px] shrink-0 text-muted-foreground" />
      </div>
    ))}
  </>
);
/* The period's card when the runs are missing: never "0 km run", never a count of lifts called sessions. */
const Period = () => (
  <>
    <h2 className="mt-7 text-[1.25rem] font-bold">This period</h2>
    <Seg
      small
      className="mt-2.5 [&>.bg-foreground]:bg-foreground/15 [&>.bg-foreground]:text-foreground"
      on={1}
      options={["1W", "1M", ...["3M", "6M", "1Y"].map((r) => <span key={r} className="flex items-center gap-1">{r} <Lock className="size-[13px]" /></span>)]}
    />
    <Card className="mt-3 p-4">
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {(
          [
            ["–", "sessions"],
            ["126.2k", "kg lifted"],
            ["–", "km run"],
          ] as const
        ).map(([n, u]) => (
          <div key={u} className="min-w-max flex-1">
            <p className={cn("text-[1.5rem] font-bold leading-tight", n === "–" && "text-muted-foreground")}>{n}</p>
            <p className="text-[0.875rem] text-muted-foreground">{u}</p>
          </div>
        ))}
      </div>
      <p className="mt-3 border-t border-border pt-3 text-[0.875rem] text-muted-foreground">Sessions and distance need your runs, which couldn’t load.</p>
    </Card>
  </>
);
export const SUall = () => <Page />;
export const SUopen = () => <Page st={{ lift: "wait", run: "wait", body: "wait", food: "wait" }} />;
export const SUmeals = () => <Page st={{ ...OK, food: "wait" }} />;
export const SUruns = () => <Page st={{ ...OK, run: "wait" }} />;
export const SUslow = () => <Page st={{ ...OK, food: "slow" }} />;
export const SUfail = () => <Page st={{ ...OK, food: "fail" }} />;
export const SUnorun = () => <Page st={{ ...OK, run: "fail" }} />;
export const SUnorunlow = () => <Page st={{ ...OK, run: "fail" }} scroll={610} below={<><Before runs={false} /><Period /></>} />;
export const SUnolift = () => <Page st={{ ...OK, lift: "fail" }} />;
export const SUnone = () => <Page st={{ ...OK, lift: "fail", run: "fail" }} />;
export const SUmore = () => <Page scroll={400} below={<Before />} />;
export const SUbig = () => <Page st={{ ...OK, food: "fail" }} below={<><Before /><Period /></>} />;
export const SUsmall = () => <Page h={693} st={{ ...OK, food: "fail" }} scroll={150} />;
/* The moving picture: each part comes in where its grey shape was. */
export const SUmove = () => {
  const t = useT();
  const at = (ms: number) => ({ st: (t >= ms ? "ok" : "wait") as State, o: ease(t - ms, 260) });
  const lift = at(500),
    body = at(750),
    run = at(1000),
    food = at(2600);
  return <Page st={{ lift: lift.st, run: run.st, body: body.st, food: food.st }} fade={{ story: run.o, lift: lift.o, run: run.o, body: body.o, food: food.o }} />;
};
