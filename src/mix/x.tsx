/** Mockup only: the streak's calendar (study 94). */
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { FoodIcon, LiftIcon, RunIcon, StreakIcon } from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import { Card, Disc, StatusBar, type Tone } from "./kit";
import { ease, spring, TALL, useT } from "./motion";

type Mark = "logged" | "rest" | "off" | "none" | "ahead";
/* December 2026: a 24-day streak since the 3rd, the plan resting on Sundays. */
const REST = [6, 13, 20];
const OFF = [16, 25];
const markOf = (d: number, zero?: boolean): Mark => (d > 26 || (zero && d === 26) ? "ahead" : zero || d < 3 ? "none" : REST.includes(d) ? "rest" : OFF.includes(d) ? "off" : "logged");
const NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const nameOf = (d: number) => `${NAMES[(d + 1) % 7]} ${d} December`;
type Did = [string, Tone, typeof LiftIcon];
const DID: Record<number, Did[]> = {
  26: [["Easy run", "run", RunIcon], ["2 meals", "food", FoodIcon]],
  23: [["Push", "lift", LiftIcon], ["3 meals", "food", FoodIcon]],
};
const TAG: Record<Mark, string> = { logged: "Logged", rest: "Rest day", off: "Day off", none: "Nothing logged", ahead: "" };

function Ring({ mark, className }: { mark: Mark; className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={cn("absolute", className)} fill="none">
      {mark === "logged" && <circle cx="20" cy="20" r="20" fill="hsl(var(--lifting))" opacity=".34" />}
      {mark === "rest" && <circle cx="20" cy="20" r="18.6" stroke="hsl(var(--lifting))" strokeWidth="2.4" />}
      {mark === "off" && <circle cx="20" cy="20" r="18.6" stroke="hsl(var(--lifting))" strokeWidth="2.6" strokeDasharray="4.3 4.1" />}
    </svg>
  );
}
const cell = (d: number): [number, number] => [d % 7, Math.floor(d / 7)]; // the 1st is a Tuesday
function Month({ from, on, s, zero }: { from: number; on: number; s: number; zero?: boolean }) {
  const [x0, y0] = cell(from),
    [x1, y1] = cell(on);
  return (
    <Card className="mt-5 px-3 pb-3.5 pt-2.5">
      <div className="@container">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="chip-edge flex size-[42px] shrink-0 items-center justify-center rounded-full bg-muted">
          <ChevronLeft className="size-5" />
        </span>
        <h2 className="min-w-0 flex-1 text-center text-[1.125rem] font-bold leading-tight @max-[10rem]:order-first @max-[10rem]:basis-full">December 2026</h2>
        <span className="chip-edge flex size-[42px] shrink-0 items-center justify-center rounded-full bg-muted opacity-40">
          <ChevronRight className="size-5" />
        </span>
      </div>
      </div>
      <div className="@container mt-2.5 grid grid-cols-7 text-center text-[0.8125rem] text-muted-foreground">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <span key={d}>
            {d[0]}
            <span className="@max-[17rem]:hidden">{d.slice(1)}</span>
          </span>
        ))}
      </div>
      <div className="@container mt-1.5">
      <div className="relative grid grid-cols-7">
        {/* The chosen day: the same neutral outline as Your week, gliding to it. */}
        <span className="absolute flex h-1/5 w-[14.2857%] items-center justify-center" style={{ left: `${(x0 + (x1 - x0) * s) * 14.2857}%`, top: `${(y0 + (y1 - y0) * s) * 20}%` }}>
          <span className="size-[42px] rounded-full border-2 border-foreground" />
        </span>
        <span />
        {Array.from({ length: 31 }, (_, i) => {
          const d = i + 1;
          const m = markOf(d, zero);
          const today = d === 26;
          return (
            <span key={d} className={cn("relative flex h-[44px] items-center justify-center text-[min(0.9375rem,7.4cqw)] font-semibold tabular-nums", (m === "none" || m === "ahead") && "text-muted-foreground")}>
              {today ? <span className={cn("absolute size-[33px] rounded-full", zero ? "bg-foreground/15" : "bg-foreground")} /> : <Ring mark={m} className="size-[33px]" />}
              <span className={cn("relative", today && (zero ? "text-foreground" : "text-background"))}>{d}</span>
            </span>
          );
        })}
      </div>
      </div>
      {!zero && (
        <div className="mt-2 flex flex-wrap justify-center gap-x-3.5 gap-y-1.5 text-[0.875rem] text-muted-foreground">
          {(["logged", "rest", "off"] as const).map((m) => (
            <span key={m} className="flex items-center gap-1.5">
              <span className="relative size-[15px] shrink-0">
                <Ring mark={m} className="inset-0" />
              </span>
              {TAG[m]}
            </span>
          ))}
          <span className="flex items-center gap-1.5">
            <span className="size-[15px] shrink-0 rounded-full bg-foreground" />
            Today
          </span>
        </div>
      )}
    </Card>
  );
}
/* What the chosen day was, only as far as the streak itself knows. */
function Why({ d, zero, o = 1 }: { d: number; zero?: boolean; o?: number }) {
  const m = markOf(d, zero);
  return (
    <Card className="mt-3 flex min-h-[100px] flex-col justify-center px-4 py-3">
      <div style={{ opacity: o }}>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="text-[1.0625rem] font-bold">{zero ? "Today" : nameOf(d)}</p>
          {TAG[m] && <p className="rounded-full bg-lifting/20 px-3 py-1 text-[0.875rem] font-semibold text-lifting-strong">{TAG[m]}</p>}
        </div>
        {DID[d] && !zero ? (
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">
            {DID[d].map(([t, tone, I]) => (
              <span key={t} className="flex items-center gap-2 text-[0.9375rem]">
                <Disc tone={tone} I={I} className="size-[28px] [&>svg]:size-[15px]" /> {t}
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-1.5 text-[0.9375rem] leading-snug text-muted-foreground">
            {zero
              ? "Log a workout, a run or a meal and your streak starts."
              : m === "rest"
                ? "Your plan’s rest day. It keeps your streak going."
                : m === "off"
                  ? "Nothing logged. One day off in any seven is covered."
                  : "Nothing logged."}
          </p>
        )}
      </div>
    </Card>
  );
}
function Streak({ from, on, s = 1, zero, h = 852 }: { from?: number; on: number; s?: number; zero?: boolean; h?: number }) {
  const shown = s > 0.35 ? on : (from ?? on);
  const k = zero ? 0 : 24 / 30;
  return (
    <div className="relative flex w-full flex-col overflow-hidden bg-background px-4 pb-[30px] pt-[56px] text-foreground" style={TALL || h < 800 ? { minHeight: h } : { height: h }}>
      {/* Theirs: the soft lilac light at the top of the page. */}
      <span className="absolute inset-x-0 top-0 h-[330px] bg-[radial-gradient(120%_100%_at_70%_0%,hsl(var(--lifting)/.2),transparent_70%)]" />
      <StatusBar />
      <div className="relative flex min-h-11 items-center gap-3">
        <X className="size-[24px] shrink-0" strokeWidth={2.2} />
        <h1 className="text-[1.375rem] font-bold">Your streak</h1>
      </div>
      <div className="relative mt-3 flex flex-wrap items-center justify-center gap-x-3">
        <StreakIcon className={cn("size-[46px] shrink-0", zero ? "text-muted-foreground" : "fill-lifting text-lifting-strong")} />
        {zero ? (
          <p className="text-[1.875rem] font-bold leading-tight">Start a streak</p>
        ) : (
          <p className="text-[3.375rem] font-bold leading-none tabular-nums">
            24 <span className="-ml-1 text-[1.3125rem] font-semibold text-muted-foreground">days</span>
          </p>
        )}
      </div>
      {!zero && (
        <p className="relative mt-1.5 text-center text-[1rem] text-muted-foreground">
          3–26 December · <span className="font-semibold text-foreground">Your longest</span>
        </p>
      )}
      <Month from={from ?? on} on={on} s={s} zero={zero} />
      <Why d={shown} zero={zero} o={from === undefined ? 1 : s > 0.35 ? Math.min(1, (s - 0.35) / 0.5) : 1 - s / 0.35} />
      {/* Theirs' button, carrying what theirs left out: the next badge and how close it is. */}
      <div className="@container relative mt-auto pt-3">
        <div className="chip-edge flex min-h-[66px] items-center gap-3 rounded-[24px] bg-muted px-4 py-2">
          <span className="relative flex size-[46px] shrink-0 items-center justify-center @max-[13rem]:hidden">
            <svg viewBox="0 0 46 46" className="absolute inset-0 -rotate-90" fill="none">
              <circle cx="23" cy="23" r="21.5" stroke="hsl(var(--foreground))" strokeOpacity=".14" strokeWidth="2.5" />
              {k > 0 && <circle cx="23" cy="23" r="21.5" stroke="hsl(var(--lifting))" strokeWidth="2.5" strokeLinecap="round" pathLength="1" strokeDasharray={`${k} 1`} />}
            </svg>
            <img src={`${import.meta.env.BASE_URL}badges/${zero ? "three_day" : "month_master"}.webp`} alt="" className="size-[33px] object-contain opacity-80 grayscale" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[1.0625rem] font-semibold leading-snug">See your badges</span>
            <span className="block text-[0.875rem] leading-snug text-muted-foreground">{zero ? "First one at 3 days" : "6 days to a 30\u2011day streak"}</span>
          </span>
          <ChevronRight className="size-[18px] shrink-0 text-muted-foreground" />
        </div>
      </div>
    </div>
  );
}
export const SXopen = () => <Streak on={26} />;
export const SXrest = () => <Streak on={20} />;
export const SXoff = () => <Streak on={16} />;
export const SXlog = () => <Streak on={23} />;
export const SXzero = () => <Streak on={26} zero />;
export const SXsmall = () => <Streak on={20} h={693} />;
/* The moving picture: today, a rest day, a day off, a day with training, then today. */
export const SXmove = () => {
  const t = useT();
  const steps: [number, number][] = [
    [1200, 20],
    [2900, 16],
    [4600, 23],
    [6200, 26],
  ];
  let was = 26,
    on = 26,
    s = 1,
    tap = 0;
  for (const [ms, d] of steps) {
    if (t >= ms) {
      was = on;
      on = d;
      s = spring(t - ms);
    }
    if (t >= ms - 120 && t < ms + 260) tap = t < ms ? (t - ms + 120) / 120 : 1 - ease(t - ms - 60, 200);
  }
  const next = steps.find(([ms]) => t >= ms - 120 && t < ms + 260)?.[1] ?? on;
  const [x, y] = cell(next);
  return (
    <div className="relative">
      <Streak from={was} on={on} s={s} />
      <span className="absolute z-50 size-[44px] rounded-full bg-foreground/35" style={{ left: 29 + (x + 0.5) * 47.86 - 22, top: 0, transform: `translateY(${GRID + (y + 0.5) * 44 - 22}px)`, opacity: tap }} />
    </div>
  );
};
/* Where the month's first row starts on the 852-point phone. */
const GRID = 300;
