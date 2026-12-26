/** Mockup only: shared training weeks, on someone's profile (study 91). */
import type { ReactNode } from "react";
import { Ban, ChevronLeft, ChevronRight, MoreHorizontal, Trophy } from "lucide-react";
import { LiftIcon, RaceIcon, RunIcon } from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import dark from "./assets/post-dark.jpg";
import bright from "./assets/post-light.jpg";
import { Card, Face, Seg, StatusBar, TabBar } from "./kit";
import { Roll } from "./l";
import { ease, spring, useT } from "./motion";

/* Twelve weeks, Monday first. R run, L lift, B both, . nothing shared. */
const WEEKS = ["R..L...", "..L...R", ".R..L..", "L...R..", "..R..B.", "R.L....", ".L..R.R", ".......", "..L.R.R", "R..L..R", "L.R.B.R", "R.L.R.."];
type Wk = { when: string; n: string; km: string; kg: string; rows: [("run" | "lift"), string, string, string][] };
const NOW: Wk = { when: "21–27 December", n: "3", km: "13.2", kg: "4,860", rows: [["run", "Easy run", "Fri 25 Dec", "6.2 km"], ["lift", "Push day", "Wed 23 Dec", "4,860 kg"], ["run", "Tempo run", "Mon 21 Dec", "7.0 km"]] };
const BEFORE: Wk = { when: "14–20 December", n: "5", km: "27.4", kg: "9,120", rows: [["run", "Long run", "Sun 20 Dec", "14.2 km"], ["lift", "Leg day", "Fri 18 Dec", "7,300 kg"], ["run", "Easy run", "Fri 18 Dec", "5.2 km"], ["run", "Intervals", "Wed 16 Dec", "8.0 km"], ["lift", "Pull day", "Mon 14 Dec", "1,820 kg"]] };
const NINE: Wk = { when: "7–13 December", n: "3", km: "18.6", kg: "5,240", rows: [["run", "Long run", "Sun 13 Dec", "13.0 km"], ["lift", "Push day", "Thu 10 Dec", "5,240 kg"], ["run", "Easy run", "Mon 7 Dec", "5.6 km"]] };
const EIGHT: Wk = { when: "30 Nov – 6 Dec", n: "3", km: "16.9", kg: "4,980", rows: [["run", "Long run", "Sun 6 Dec", "11.7 km"], ["run", "Easy run", "Fri 4 Dec", "5.2 km"], ["lift", "Pull day", "Wed 2 Dec", "4,980 kg"]] };
/* A week with nothing shared: they may well have trained. */
const NONE: Wk = { when: "23–29 November", n: "0", km: "0", kg: "0", rows: [] };
const OF: Record<number, Wk> = { 11: NOW, 10: BEFORE, 9: NINE, 8: EIGHT, 7: NONE };
/* A shape for each sport, so the weeks read without colour. */
function Mark({ k, s = 13 }: { k: string; s?: number }) {
  if (k === ".") return <span className="size-[4px] rounded-full bg-muted-foreground/35" />;
  if (k === "R") return <span className="rounded-full bg-running" style={{ width: s, height: s }} />;
  if (k === "L") return <span className="rotate-45 rounded-[2px] bg-lifting" style={{ width: s * 0.8, height: s * 0.8 }} />;
  return (
    <span className="relative flex items-center justify-center rounded-full bg-running" style={{ width: s + 3, height: s + 3 }}>
      <span className="rotate-45 rounded-[1.5px] bg-lifting shadow-[0_0_0_1.5px_hsl(var(--card))]" style={{ width: s * 0.55, height: s * 0.55 }} />
    </span>
  );
}
function Grid({ at }: { at: number }) {
  return (
    <div className="flex">
      <div className="mr-1.5 flex w-[14px] flex-col py-1.5 text-[11px] font-medium text-muted-foreground">
        {["M", "", "W", "", "F", "", "S"].map((d, i) => (
          <span key={i} className="flex h-[18px] items-center">
            {d}
          </span>
        ))}
      </div>
      <div className="relative flex flex-1">
        {WEEKS.map((w, i) => (
          <div key={i} className="flex flex-1 flex-col py-1.5">
            {[...w].map((k, j) => (
              <span key={j} className={cn("flex h-[18px] items-center justify-center", i === 11 && j > 5 && "opacity-40")}>
                <Mark k={k} />
              </span>
            ))}
          </div>
        ))}
        <span className="absolute inset-y-0 left-0 rounded-full border-2 border-foreground bg-foreground/8" style={{ width: `${100 / 12}%`, transform: `translateX(${at * 100}%)` }} />
      </div>
    </div>
  );
}
const Arrow = ({ I, off, down = 0 }: { I: typeof ChevronLeft; off?: boolean; down?: number }) => (
  <span className={cn("flex size-11 items-center justify-center rounded-full bg-muted", off && "opacity-35")} style={{ transform: `scale(${1 - down * 0.08})` }}>
    <I className="size-[21px]" />
  </span>
);
function Weeks({ wk, from, s = 1, at, down, first }: { wk: Wk; from?: Wk; s?: number; at: number; down?: number; first?: boolean }) {
  const fig = (k: "n" | "km" | "kg", unit: string) => (
    <div className="flex-1 text-center [&+div]:border-l [&+div]:border-border">
      <p className="flex justify-center text-[24px] font-bold leading-none tabular-nums">{from ? <Roll from={from[k]} to={wk[k]} s={s} /> : wk[k]}</p>
      <p className="mt-1.5 text-[14px] text-muted-foreground">{unit}</p>
    </div>
  );
  return (
    <Card className="px-3 pb-1 pt-3">
      <Grid at={at} />
      <div className="mt-2.5 flex items-center justify-between border-t border-border pt-2.5">
        <Arrow I={ChevronLeft} down={down} />
        <p className="text-[18px] font-bold">{wk.when}</p>
        <Arrow I={ChevronRight} off={first} />
      </div>
      <div className="mt-2 flex pb-3.5">
        {fig("n", "sessions")}
        {fig("km", "km run")}
        {fig("kg", "kg lifted")}
      </div>
      {wk.rows.length === 0 && <p className="border-t border-border py-5 text-center text-[16px] text-muted-foreground">No sessions shared this week</p>}
      <div style={{ opacity: from ? ease(s * 100, 100) : 1 }}>
        {wk.rows.map(([sport, name, day, big]) => {
          const I = sport === "run" ? RunIcon : LiftIcon;
          return (
            <div key={name + day} className="flex min-h-[58px] items-center gap-3 border-t border-border">
              <span className={cn("flex size-[38px] items-center justify-center rounded-full", sport === "run" ? "bg-running/15 text-running-strong" : "bg-lifting/15 text-lifting-strong")}>
                <I className="size-[19px]" />
              </span>
              <div className="flex-1">
                <p className="text-[16px] font-semibold leading-snug">{name}</p>
                <p className="text-[14px] text-muted-foreground">{day}</p>
              </div>
              <p className="text-[16px] font-bold">{big}</p>
              <ChevronRight className="size-[18px] text-muted-foreground" />
            </div>
          );
        })}
      </div>
    </Card>
  );
}
const Who = ({ blocked }: { blocked?: boolean }) => (
  <>
    <div className="flex items-center justify-between">
      <span className="chip-edge flex size-11 items-center justify-center rounded-full bg-card">
        <ChevronLeft className="size-[22px]" />
      </span>
      <span className="chip-edge flex size-11 items-center justify-center rounded-full bg-card">
        <MoreHorizontal className="size-[21px]" />
      </span>
    </div>
    <div className="mt-3 flex items-center gap-4">
      {/* Ours: the ring is what they train, half and half for both, and a very
          soft light of the same two colours behind it. */}
      <span className="relative">
        {!blocked && (
          <span
            className="absolute -inset-[58px] opacity-35 dark:opacity-45"
            style={{ background: "radial-gradient(circle at 34% 50%, hsl(var(--lifting) / .55), transparent 62%), radial-gradient(circle at 66% 50%, hsl(var(--running) / .5), transparent 62%)", maskImage: "radial-gradient(circle, #000 30%, transparent 70%)" }}
          />
        )}
        <span className={cn("relative block rounded-full p-[3px]", !blocked && "bg-[conic-gradient(from_180deg,hsl(var(--lifting))_0deg_180deg,hsl(var(--running))_180deg_360deg)]")}>
          {blocked ? (
            <span className="flex size-[78px] items-center justify-center rounded-full bg-muted text-[30px] font-bold text-muted-foreground">N</span>
          ) : (
            <Face who="nina" className="size-[78px] border-[3px] border-background" />
          )}
        </span>
      </span>
      <div className="relative min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <h1 className="text-[27px] font-bold leading-tight">Nina Falk</h1>
          <span className="chip-edge flex h-10 items-center rounded-full bg-muted px-4 text-[15px] font-semibold">{blocked ? "Unblock" : "Following"}</span>
        </div>
        <p className="mt-1 text-[15px] text-muted-foreground">
          <b className="text-foreground">48</b> followers · <b className="text-foreground">61</b> following
        </p>
      </div>
    </div>
    {!blocked && (
      <p className="mt-3 inline-flex min-h-[34px] items-center gap-1.5 rounded-[17px] bg-running/12 px-3 py-1.5 text-[14px] leading-snug font-semibold text-running-strong">
        <RaceIcon className="size-[17px]" /> Training for Paris Marathon · 15 weeks
      </p>
    )}
  </>
);
const Head = () => (
  <div className="mb-2.5 mt-5 flex items-end justify-between">
    <div>
      <h2 className="text-[20px] font-bold leading-tight">Shared training</h2>
      <p className="text-[14px] text-muted-foreground">Last 12 weeks</p>
    </div>
    <span className="flex items-center gap-1.5 text-[14px] text-muted-foreground">
      <Mark k="R" s={10} /> Run <span className="w-1" /> <Mark k="L" s={11} /> Lift
    </span>
  </div>
);
const Rest = () => (
  <>
    <h2 className="mb-2.5 mt-7 text-[20px] font-bold">Badges</h2>
    <Card className="flex justify-between p-4 text-center text-[13px]">
      {["First 10K", "50 sessions", "8-week streak", "Night run"].map((b) => (
        <span key={b} className="flex w-[74px] flex-col items-center gap-2 text-muted-foreground">
          <span className="flex size-[48px] items-center justify-center rounded-full bg-achievement/15">
            <Trophy className="size-[22px] text-achievement-strong" />
          </span>
          {b}
        </span>
      ))}
    </Card>
    <h2 className="mb-2.5 mt-7 text-[20px] font-bold">Shared highlights</h2>
    <div className="flex gap-3">
      {(
        [
          ["R", "Longest run", "14.2", "km", "5:49 /km"],
          ["L", "Top lift", "7.3", "t", "Leg day"],
        ] as const
      ).map(([k, t, n, u, sub]) => (
        <Card key={t} className="flex-1 p-3.5">
          <p className="flex items-center gap-2 text-[15px] font-semibold">
            <Mark k={k} s={11} /> {t}
          </p>
          <p className="mt-1.5 text-[27px] font-bold leading-none">
            {n} <span className="text-[15px] font-medium text-muted-foreground">{u}</span>
          </p>
          <p className="mt-1.5 text-[14px] text-muted-foreground">{sub}</p>
        </Card>
      ))}
    </div>
    <div className="mb-2.5 mt-7 flex items-center justify-between">
      <h2 className="text-[20px] font-bold">Recent sessions</h2>
      <Seg small options={["All", "Lifts", "Runs"]} on={0} />
    </div>
    <Card className="overflow-hidden p-4">
      <div className="flex items-center gap-3">
        <Face who="nina" className="size-[42px]" />
        <div>
          <p className="text-[16px] font-bold">Easy run</p>
          <p className="text-[14px] text-muted-foreground">Friday 18:10 · 6.2 km · 5:52 /km</p>
        </div>
      </div>
      <img src={document.documentElement.classList.contains("dark") ? dark : bright} alt="" className="mt-3 block aspect-[5/2] w-full rounded-[14px]" />
    </Card>
  </>
);
const Shell = ({ children, scroll = 0, h = 852 }: { children: ReactNode; scroll?: number; h?: number }) => (
  <div className="relative w-full overflow-hidden bg-background text-foreground" style={{ height: h }}>
    <div className="px-4 pt-[56px]" style={{ transform: `translateY(${-scroll}px)` }}>
      {children}
    </div>
    {scroll > 0 && <div className="absolute inset-x-0 top-0 h-[60px] bg-gradient-to-b from-background from-80% to-transparent" />}
    <StatusBar />
    <TabBar active={3} />
  </div>
);
export const SOnow = () => (
  <Shell>
    <Who />
    <Head />
    <Weeks wk={NOW} at={11} first />
  </Shell>
);
export const SObefore = () => (
  <Shell scroll={110}>
    <Who />
    <Head />
    <Weeks wk={BEFORE} at={10} />
  </Shell>
);
export const SOrest = () => (
  <Shell scroll={650}>
    <Who />
    <Head />
    <Weeks wk={NOW} at={11} first />
    <Rest />
  </Shell>
);
export const SOblocked = () => (
  <Shell>
    <Who blocked />
    <div className="mt-16 flex flex-col items-center px-8 text-center">
      <span className="flex size-[64px] items-center justify-center rounded-full bg-muted">
        <Ban className="size-[28px] text-muted-foreground" />
      </span>
      <p className="mt-4 text-[20px] font-bold">You blocked Nina Falk</p>
      <p className="mt-1.5 text-[16px] leading-snug text-muted-foreground">Their sessions and badges stay hidden until you unblock them.</p>
    </div>
  </Shell>
);
export const SOsmall = () => (
  <Shell h={693}>
    <Who />
    <Head />
    <Weeks wk={NOW} at={11} first />
  </Shell>
);
export const SOempty = () => (
  <Shell>
    <Who />
    <Head />
    <Weeks wk={NONE} at={7} />
  </Shell>
);
/* The moving picture: a finger slides back three weeks, then a tap on one. */
export const SOmove = () => {
  const t = useT();
  const steps: [number, number][] = [
    [1000, 10],
    [1350, 9],
    [1700, 8],
    [3300, 10],
  ];
  let i = 11,
    was = 11,
    s = 1,
    at = 11;
  for (const [ms, to] of steps)
    if (t >= ms) {
      was = i;
      i = to;
      s = spring(t - ms);
      at += (to - was) * s;
    }
  const finger = t > 850 && t < 2300 ? Math.min(1, (t - 850) / 120) * (t > 2150 ? 1 - (t - 2150) / 150 : 1) : 0;
  return (
    <Shell>
      <Who />
      <Head />
      <div className="relative">
        <Weeks wk={OF[i]} from={i === 11 ? undefined : OF[was]} s={s} at={at} first={i === 11} />
        <span className="absolute top-[98px] size-[44px] rounded-full bg-foreground/25 ring-1 ring-foreground/40" style={{ left: 32 + (at + 0.5) * 25.4 - 22, opacity: finger }} />
      </div>
    </Shell>
  );
};
