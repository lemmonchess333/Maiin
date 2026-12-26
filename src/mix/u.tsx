/** Mockup only: Progress with only some data (study 93). */
import type { ComponentType, ReactNode } from "react";
import { ArrowRight, ChevronRight, RotateCw } from "lucide-react";
import AnatomyFigure from "@/components/workout/AnatomyFigure";
import { BodyWeightIcon, FoodIcon, LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import { regionStates, sessionLooks } from "@/lib/muscleMapRegions";
import { cn } from "@/lib/utils";
import { Disc, Seg, StatusBar, TabBar, type Tone } from "./kit";
import { ease, useT } from "./motion";

type State = "wait" | "ok" | "fail" | "slow";
const MAIN = ["Chest", "FrontDelts", "Quads", "Lats", "Hamstrings", "Calves"];
const HELP = ["Triceps", "SideDelts", "Glutes", "UpperBack", "Abs"];
const LIT = regionStates(sessionLooks([...MAIN.map((muscle) => ({ muscle, main: 1, helping: 0 })), ...HELP.map((muscle) => ({ muscle, main: 0, helping: 1 }))] as never));
const NOTHING = new Map();
const Grey = ({ className }: { className?: string }) => <span className={cn("block rounded-full bg-foreground/10", className)} />;
const line = (v: number[]) => v.map((y, i) => `${i ? "L" : "M"}${(i * 46) / (v.length - 1) + 1} ${22 - y * 0.2}`).join("");

type R = { name: string; I: ComponentType<{ className?: string }>; tone: Tone; hue: string; say: string; n: string; unit: string; line?: number[]; what: string };
const ROWS: R[] = [
  { name: "Lifting", I: LiftIcon, tone: "lift", hue: "var(--lifting)", say: "9 of 13 muscles on target", n: "3", unit: "bests", what: "workouts" },
  { name: "Running", I: RunIcon, tone: "run", hue: "var(--running)", say: "Easy pace 7\u00a0s/km faster", n: "48:33", unit: "10K", what: "runs" },
  { name: "Body", I: BodyWeightIcon, tone: "water", hue: "var(--teal)", say: "Down 1.1\u00a0kg since 27\u00a0Nov", n: "82.3", unit: "kg", line: [100, 92, 95, 74, 62, 66, 40, 22], what: "weigh-ins" },
  { name: "Food", I: FoodIcon, tone: "food", hue: "var(--nutrition)", say: "165 g protein a day", n: "2,253", unit: "kcal", line: [40, 90, 30, 74, 52, 96, 34, 70, 48, 88], what: "meals" },
];
function Line({ r, st, s = 1 }: { r: R; st: State; s?: number }) {
  return (
    <div className="flex min-h-[62px] items-center gap-2.5 py-1.5 [&+div]:border-t [&+div]:border-border">
      <Disc tone={r.tone} I={r.I} className="size-9 [&>svg]:size-[19px]" />
      <div className="min-w-0 flex-1">
        <p className="text-[17px] font-semibold leading-snug">{r.name}</p>
        {st === "wait" ? (
          <Grey className="mb-[3px] mt-1.5 h-[11px] w-[120px]" />
        ) : (
          <p className="text-pretty text-[14px] leading-snug text-muted-foreground" style={{ opacity: s }}>
            {st === "ok" ? r.say : st === "fail" ? `Couldn’t load your ${r.what}` : "Taking longer than usual"}
          </p>
        )}
      </div>
      {st === "ok" && (
        <span className="flex items-center gap-2" style={{ opacity: s }}>
          {r.line && (
            <svg width="48" height="24" fill="none" className="max-[360px]:hidden">
              <path d={line(r.line)} stroke={`hsl(${r.hue})`} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
          <span className="min-w-[60px] text-right text-[19px] font-bold tabular-nums">
            {r.n} <span className="-ml-0.5 text-[14px] font-medium text-muted-foreground">{r.unit}</span>
          </span>
        </span>
      )}
      {st === "wait" && <Grey className="h-[18px] w-[70px]" />}
      {(st === "fail" || st === "slow") && (
        <span className="chip-edge flex h-9 items-center gap-1.5 rounded-full bg-muted px-3 text-[14px] font-semibold">
          <RotateCw className="size-[14px]" /> {st === "fail" ? "Try again" : "Reload"}
        </span>
      )}
      <ChevronRight className="-ml-1 size-[18px] shrink-0 text-muted-foreground" />
    </div>
  );
}
type All = { lift: State; run: State; body: State; food: State };
const OK: All = { lift: "ok", run: "ok", body: "ok", food: "ok" };
function Page({ st = OK, fade = {}, h = 852, scroll = 0, story = true, below }: { st?: All; fade?: Partial<Record<"story" | keyof All, number>>; h?: number; scroll?: number; story?: boolean; below?: ReactNode }) {
  // The headline speaks for lifts and runs together, so it waits for both, and for nothing else.
  const told = story && st.lift === "ok" && st.run === "ok";
  const lost = st.lift === "fail" || st.run === "fail";
  const s = fade.story ?? 1;
  const f = [fade.lift, fade.run, fade.body, fade.food];
  const v = [st.lift, st.run, st.body, st.food];
  return (
    <div className="relative w-full overflow-hidden bg-background text-foreground" style={{ height: h }}>
      <div className="px-4 pt-[56px]" style={{ transform: `translateY(${-scroll}px)` }}>
        <div className="flex h-11 items-center justify-between">
          <h1 className="text-[32px] font-bold">Progress</h1>
          <span className="text-[16px] font-semibold">All sessions</span>
        </div>
        <Seg small className="mt-2" options={["Overview", "Bests"]} on={0} />
        {!lost && (
          <>
            <div className="relative mt-4 h-[116px]">
              {told ? (
                <div style={{ opacity: s }}>
                  <h2 className="text-[29px] font-bold leading-[1.08]">
                    You’re <span className="text-lifting-strong">stronger</span> and <span className="text-running-strong">faster</span> this month
                  </h2>
                  <p className="mt-1.5 text-[15px] leading-snug text-muted-foreground">9 of 14 lifts went up in the last 4 weeks. Your easy runs got faster.</p>
                </div>
              ) : null}
              {(!told || s < 1) && (
                <div className="absolute inset-0 pt-1.5" style={{ opacity: told ? 1 - s : 1 }}>
                  <Grey className="h-[22px] w-[300px]" />
                  <Grey className="mt-[10px] h-[22px] w-[190px]" />
                  <Grey className="mt-4 h-[12px] w-[330px]" />
                </div>
              )}
            </div>
            <div className="relative mt-1 flex h-[206px] justify-center gap-10">
              {(["front", "back"] as const).map((side) => (
                <span key={side} className="relative">
                  <AnatomyFigure side={side} muscles={NOTHING} className="h-[206px] w-auto" />
                  {told && (
                    <span className="absolute inset-0" style={{ opacity: s }}>
                      <AnatomyFigure side={side} muscles={LIT} className="h-[206px] w-auto" />
                    </span>
                  )}
                </span>
              ))}
            </div>
          </>
        )}
        <div className={lost ? "mt-4" : "mt-3"}>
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
const Before = () => (
  <>
    <h2 className="mb-1 mt-7 text-[20px] font-bold">What went up</h2>
    {(
      [
        ["Bench Press", "6 reps · since 23 November", "80", "82.5", "kg"],
        ["Deadlift", "5 reps · since 25 November", "137.5", "145", "kg"],
        ["Easy pace", "Average · since 28 November", "5:57", "5:50", "/km"],
      ] as const
    ).map(([a, b, c, d, u]) => (
      <div key={a} className="flex h-[62px] items-center gap-3 [&+div]:border-t [&+div]:border-border">
        <div className="flex-1">
          <p className="text-[17px] font-semibold leading-snug">{a}</p>
          <p className="text-[14px] text-muted-foreground">{b}</p>
        </div>
        <span className="flex items-center gap-1.5 text-[16px] text-muted-foreground">
          {c} <ArrowRight className="size-4" />
          <b className="text-[19px] text-foreground">
            {d} <span className="-ml-0.5 text-[14px] font-medium text-muted-foreground">{u}</span>
          </b>
        </span>
        <ChevronRight className="-ml-1 size-[18px] text-muted-foreground" />
      </div>
    ))}
  </>
);
export const SUall = () => <Page />;
export const SUopen = () => <Page st={{ lift: "wait", run: "wait", body: "wait", food: "wait" }} />;
export const SUmeals = () => <Page st={{ ...OK, food: "wait" }} />;
export const SUruns = () => <Page st={{ ...OK, run: "wait" }} />;
export const SUslow = () => <Page st={{ ...OK, food: "slow" }} />;
export const SUfail = () => <Page st={{ ...OK, food: "fail" }} />;
export const SUlost = () => <Page st={{ ...OK, run: "fail" }} below={<Before />} />;
export const SUmore = () => <Page scroll={400} below={<Before />} />;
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
