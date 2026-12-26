/** Mockup only: the streak's calendar (study 94). */
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { FoodIcon, LiftIcon, RunIcon, StreakIcon } from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import { Disc, StatusBar, TabBar, type Tone } from "./kit";
import { Home } from "./h";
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
    <>
      <div className="mt-4 flex flex-wrap items-center justify-end">
        <h2 className="min-w-[min(100%,6em)] flex-1 text-[1.125rem] font-bold">December 2026</h2>
        <span className="-mr-2 flex shrink-0">
          <span className="flex size-10 items-center justify-center">
            <ChevronLeft className="size-5" />
          </span>
          <span className="flex size-10 items-center justify-center text-muted-foreground opacity-50">
            <ChevronRight className="size-5" />
          </span>
        </span>
      </div>
      <div className="grid grid-cols-7 text-center text-[0.8125rem] text-muted-foreground">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      <div className="relative mt-1.5 grid grid-cols-7">
        {/* The chosen day: a neutral outline that glides, as in Your week. */}
        <span className="absolute flex h-1/5 w-[14.2857%] items-center justify-center" style={{ left: `${(x0 + (x1 - x0) * s) * 14.2857}%`, top: `${(y0 + (y1 - y0) * s) * 20}%` }}>
          <span className="size-[43px] rounded-full border-2 border-foreground" />
        </span>
        <span />
        {Array.from({ length: 31 }, (_, i) => {
          const d = i + 1;
          const m = markOf(d, zero);
          return (
            <span key={d} className={cn("relative flex h-[46px] items-center justify-center text-[0.9375rem] font-semibold tabular-nums", (m === "none" || m === "ahead") && "text-muted-foreground")}>
              <Ring mark={m} className="size-[34px]" />
              <span className={cn("relative", d === 26 && "underline decoration-2 underline-offset-[3px]")}>{d}</span>
            </span>
          );
        })}
      </div>
      <div className={cn("mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-[0.875rem] text-muted-foreground", zero && "hidden")}>
        {(["logged", "rest", "off"] as const).map((m) => (
          <span key={m} className="flex items-center gap-2">
            <span className="relative size-[18px]">
              <Ring mark={m} className="inset-0" />
            </span>
            {TAG[m]}
          </span>
        ))}
      </div>
    </>
  );
}
/* What the chosen day was, only as far as the streak itself knows. */
function Why({ d, zero, o = 1 }: { d: number; zero?: boolean; o?: number }) {
  const m = markOf(d, zero);
  return (
    <div className="mt-3.5 flex min-h-[98px] flex-col justify-center rounded-[20px] bg-card px-4 py-3 surface-flat">
      <div style={{ opacity: o }}>
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <p className="text-[1.0625rem] font-bold">{zero ? "Today" : nameOf(d)}</p>
          <p className={cn("text-[0.9375rem] font-semibold", m === "none" || m === "ahead" ? "text-muted-foreground" : "text-lifting-strong")}>{TAG[m]}</p>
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
          <p className="mt-1 text-[0.9375rem] leading-snug text-muted-foreground">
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
    </div>
  );
}
function Sheet({ children, h, zero }: { zero?: boolean; children: ReactNode; h: number }) {
  return (
    <div className="relative w-full overflow-hidden bg-background text-foreground" style={TALL ? undefined : { height: h }}>
      {!TALL && (
        <>
          <div className="absolute inset-0 [&>*]:!w-full">
            <Home days={zero ? 0 : 24} />
          </div>
          <TabBar active={0} />
          <div className="absolute inset-0 z-30 bg-black/65" />
          <span className="absolute inset-x-0 top-0 z-40 text-white">
            <StatusBar onPhoto />
          </span>
        </>
      )}
      <div className={cn("z-40 rounded-t-[28px] bg-background px-4 pb-[26px] pt-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/.12)]", TALL ? "relative" : "absolute inset-x-0 bottom-0")}>
        <span className="mx-auto block h-[5px] w-10 rounded-full bg-muted-foreground/45" />
        {children}
      </div>
    </div>
  );
}
function Streak({ from, on, s = 1, zero, h = 852, sub = "Since 3 December" }: { from?: number; on: number; s?: number; zero?: boolean; h?: number; sub?: string }) {
  const shown = s > 0.35 ? on : (from ?? on);
  return (
    <Sheet h={h} zero={zero}>
      <div className="@container relative">
      <div className="mt-1.5 flex items-center gap-3 @max-[13em]:flex-col @max-[13em]:items-start @max-[13em]:gap-1">
        <StreakIcon className={cn("size-[50px] shrink-0", zero ? "text-muted-foreground" : "fill-lifting text-lifting-strong")} />
        <div className="min-w-0 flex-1">
          {zero ? (
            <h1 className="text-[1.625rem] font-bold leading-tight">Start a streak</h1>
          ) : (
            <h1 className="flex flex-wrap items-baseline gap-x-1.5 text-[2.875rem] font-bold leading-none tabular-nums">
              24 <span className="text-[1.25rem] font-semibold text-muted-foreground">days</span>
            </h1>
          )}
          {!zero && <p className="mt-0.5 text-[0.9375rem] text-muted-foreground">{sub}</p>}
        </div>
        <span className="flex size-9 shrink-0 items-center justify-center self-start rounded-full bg-muted @max-[13em]:absolute @max-[13em]:right-0 @max-[13em]:top-1 text-muted-foreground">
          <X className="size-[19px]" strokeWidth={2.4} />
        </span>
      </div>
      </div>
      {/* Ours: the next badge and the longest, and now the way to the badges too. */}
      <div className="@container mt-3 rounded-[20px] bg-card px-3.5 py-2.5 surface-flat">
      <div className="flex min-h-[54px] items-center gap-3 @max-[13em]:flex-wrap">
        <img src={`${import.meta.env.BASE_URL}badges/${zero ? "three_day" : "month_master"}.webp`} alt="" className="size-[46px] shrink-0 object-contain opacity-80 grayscale" />
        <div className="min-w-0 flex-1 @max-[13em]:order-last @max-[13em]:basis-full">
          <p className="text-[1rem] font-semibold leading-snug">{zero ? "First streak badge at 3 days" : "6 days to a 30\u2011day streak"}</p>
          <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-muted track-cut">
            <span className="block h-full rounded-full bg-lifting" style={{ width: zero ? 0 : "80%" }} />
          </span>
          <p className="mt-1.5 text-[0.875rem] leading-snug text-muted-foreground">{zero ? "See your badges" : "This is your longest"}</p>
        </div>
        <ChevronRight className="ml-auto size-[18px] shrink-0 text-muted-foreground" />
      </div>
      </div>
      <Month from={from ?? on} on={on} s={s} zero={zero} />
      <Why d={shown} zero={zero} o={from === undefined ? 1 : s > 0.35 ? Math.min(1, (s - 0.35) / 0.5) : 1 - s / 0.35} />
    </Sheet>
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
      <span className="absolute z-50 size-[44px] rounded-full bg-foreground/30" style={{ left: 16 + (x + 0.5) * 51.57 - 22, top: 0, transform: `translateY(${GRID + (y + 0.5) * 46 - 22}px)`, opacity: tap }} />
    </div>
  );
};
/* Where the month's first row starts on the 852-point phone. */
const GRID = 459;
