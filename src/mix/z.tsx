/** Mockup only: looking closely at one lift (study 92). */
import type { ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Lock, Trophy } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card, Move, Seg, StatusBar } from "./kit";
import { Roll } from "./l";
import { spring, TALL, useT } from "./motion";

/* The lifter's thirteen sessions as the app has them: date, workout, its sets. */
type Pt = [string, number, string, string, number];
const D: Pt[] = [
  ["28 Sep", 87, "Push", "3 sets · 70 kg × 7", 1470],
  ["5 Oct", 87, "Push", "3 sets · 70 kg × 7", 1470],
  ["12 Oct", 90, "Push", "3 sets · 72.5 kg × 7", 1523],
  ["19 Oct", 90, "Push", "3 sets · 72.5 kg × 7", 1523],
  ["26 Oct", 72, "Push", "3 sets · 60 kg × 6", 1080],
  ["2 Nov", 93, "Push", "4 sets · 77.5 kg × 6", 1860],
  ["9 Nov", 93, "Push", "4 sets · 77.5 kg × 6", 1860],
  ["16 Nov", 93, "Push", "4 sets · 77.5 kg × 6", 1860],
  ["23 Nov", 96, "Push", "4 sets · 80 kg × 6", 1920],
  ["30 Nov", 96, "Push", "4 sets · 80 kg × 6", 1920],
  ["7 Dec", 96, "Push", "4 sets · 80 kg × 6", 1920],
  ["14 Dec", 99, "Push", "4 sets · 82.5 kg × 6", 1980],
  ["21 Dec", 99, "Push", "4 sets · 82.5 kg × 6", 1980],
];
const BEST = 11;
const W = 361,
  L = 34,
  R = 14,
  TOP = 12,
  BOT = 176;
const X = (i: number) => L + ((W - L - R) * i) / (D.length - 1);
/* Smooth, and never past a point it has not reached (monotone, as ours is). */
function curve(p: [number, number][]) {
  const n = p.length,
    dx = p.slice(1).map((q, i) => q[0] - p[i][0]),
    m = p.slice(1).map((q, i) => (q[1] - p[i][1]) / dx[i]);
  const g = p.map((_, i) => (i === 0 ? m[0] : i === n - 1 ? m[n - 2] : m[i - 1] * m[i] <= 0 ? 0 : (2 * m[i - 1] * m[i]) / (m[i - 1] + m[i])));
  return p.map((q, i) => (i === 0 ? `M${q[0]} ${q[1]}` : `C${p[i - 1][0] + dx[i - 1] / 3} ${p[i - 1][1] + (g[i - 1] * dx[i - 1]) / 3} ${q[0] - dx[i - 1] / 3} ${q[1] - (g[i] * dx[i - 1]) / 3} ${q[0]} ${q[1]}`)).join("");
}
function Chart({ on, vol, x }: { on: number; vol?: boolean; x?: number }) {
  const v = (i: number) => (vol ? D[i][4] : D[i][1]);
  const [lo, hi, ticks] = vol ? [900, 2150, [1000, 1500, 2000]] : [66, 104, [70, 80, 90, 100]];
  const Y = (n: number) => BOT - ((n - lo) * (BOT - TOP)) / (hi - lo);
  const pts = D.map((_, i): [number, number] => [X(i), Y(v(i))]);
  const line = curve(pts);
  const at = x ?? X(on);
  const near = Math.min(W - 32, Math.max(32, at));
  return (
    <svg viewBox={`0 0 ${W} 212`} className="block w-full overflow-visible" fill="none">
      <defs>
        <linearGradient id="fade" x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="hsl(var(--lifting))" stopOpacity=".34" />
          <stop offset="1" stopColor="hsl(var(--lifting))" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="lit">
          <stop offset=".25" stopColor="hsl(var(--lifting))" stopOpacity=".5" />
          <stop offset="1" stopColor="hsl(var(--lifting))" stopOpacity="0" />
        </radialGradient>
      </defs>
      {ticks.map((n) => (
        <g key={n}>
          <path d={`M${L} ${Y(n)}H${W}`} stroke="hsl(var(--border))" strokeDasharray="2 5" />
          <text x={L - 8} y={Y(n) + 4} textAnchor="end" fontSize="12.5" fill="hsl(var(--muted-foreground))">
            {vol ? `${n / 1000}t` : n}
          </text>
        </g>
      ))}
      <path d={`${line}L${X(D.length - 1)} ${BOT + 6}L${X(0)} ${BOT + 6}Z`} fill="url(#fade)" />
      <path d={line} stroke="hsl(var(--lifting))" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      {pts.map(([a, b], i) => (i === BEST ? null : <circle key={i} cx={a} cy={b} r="3.2" fill="hsl(var(--lifting))" />))}
      <path d={`M${at} ${TOP - 6}V${BOT + 8}`} stroke="hsl(var(--foreground))" strokeWidth="1.5" strokeDasharray="3 4" opacity=".7" />
      {/* A soft lilac light behind the chosen point. */}
      <circle cx={pts[on][0]} cy={pts[on][1]} r="26" fill="url(#lit)" />
      <circle cx={pts[BEST][0]} cy={pts[BEST][1]} r="6" fill="hsl(var(--achievement))" stroke="hsl(var(--background))" strokeWidth="2" />
      <circle cx={pts[on][0]} cy={pts[on][1]} r="9" fill={on === BEST ? "hsl(var(--achievement))" : "hsl(var(--lifting))"} stroke="hsl(var(--foreground))" strokeWidth="3" />
      {/* The first and last dates stand; the chosen one is a pill on the axis. */}
      {[0, D.length - 1].map((i) => (
        <text key={i} x={i ? W - 2 : L - 4} y="205" textAnchor={i ? "end" : "start"} fontSize="13.5" fill="hsl(var(--muted-foreground))" opacity={Math.abs(near - X(i)) < 70 ? 0 : 1}>
          {D[i][0]}
        </text>
      ))}
      <rect x={near - 31} y="188" width="62" height="25" rx="12.5" fill="hsl(var(--foreground))" />
      <text x={near} y="205" textAnchor="middle" fontSize="13.5" fontWeight="700" fill="hsl(var(--background))">
        {D[on][0]}
      </text>
    </svg>
  );
}
function Page({ on, vol, x, h = 852, scroll = 0, rest, from, s = 1 }: { from?: number; s?: number; on: number; vol?: boolean; x?: number; h?: number; scroll?: number; rest?: boolean }) {
  const last = D.length - 1;
  const v = vol ? D[on][4] : D[on][1];
  const up = v - (vol ? D[0][4] : D[0][1]);
  return (
    <div className="relative w-full overflow-hidden bg-background text-foreground" style={TALL ? { minHeight: h, paddingBottom: 24 } : { height: h }}>
      <div className="px-4 pt-[56px]" style={{ transform: `translateY(${-scroll}px)` }}>
        <span className="chip-edge flex size-11 items-center justify-center rounded-full bg-card">
          <ChevronLeft className="size-[22px]" />
        </span>
        <div className="@container mt-3">
        <div className="relative flex min-h-[70px] flex-wrap items-center">
          <div className="min-w-[min(100%,5em)] flex-1">
            <h1 className="text-[1.9375rem] font-bold leading-tight">Bench Press</h1>
            <p className="text-[1rem] text-muted-foreground">Chest · barbell</p>
          </div>
          <Move id="bench-press" className="ml-auto h-[96px] w-[126px] mt-[-48px] max-[340px]:mt-[-30px] @max-[14rem]:mt-1" />
        </div>
        </div>
        <Seg small options={["Progress", "Form", "Leaderboard"]} on={0} className="mt-3 [&>span]:min-h-[38px]" />
        <div className="mt-5 flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-[1rem] font-medium text-muted-foreground">
              {vol ? "Volume" : "Estimated max"}, {D[on][0]}
            </p>
            <p className="mt-0.5 flex flex-wrap items-baseline gap-1.5 text-[3.25rem] font-bold leading-none tabular-nums">
              {from === undefined || from === on ? v.toLocaleString("en-GB") : <Roll from={String(D[from][1])} to={String(v)} s={s} />}
              <span className="text-[1.3125rem] font-semibold text-muted-foreground">kg</span>
              {on === BEST && <span className="ml-1 rounded-full bg-achievement/15 px-2.5 py-1 text-[0.875rem] font-bold text-achievement-strong">Best</span>}
            </p>
            <p className="mt-1.5 text-[1.0625rem] font-semibold text-lifting-strong">{up === 0 ? "The same as 28 Sep" : `${up > 0 ? "Up" : "Down"} ${Math.abs(up).toLocaleString("en-GB")} kg since 28 Sep`}</p>
          </div>
          {on !== last && <span className="chip-edge flex min-h-9 items-center rounded-full bg-card px-3.5 text-[0.875rem] font-semibold">Latest</span>}
        </div>
        <div className="mt-3">
          <Chart on={on} vol={vol} x={x} />
        </div>
        <Card className="mt-3 flex min-h-[62px] items-center gap-3 px-4 py-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5">
          <div className="min-w-max flex-1">
            <p className="text-[1.0625rem] font-semibold leading-snug">{D[on][2]}</p>
            <p className="text-[0.875rem] text-muted-foreground">Mon {D[on][0]}</p>
          </div>
          <p className="text-[1rem] font-bold">{D[on][3]}</p>
          </div>
          <ChevronRight className="size-5 text-muted-foreground" />
        </Card>
        {/* Ours: the all-time bests are the chart's switch, underlined as they
            are now, so one pill on the page is the loud one. */}
        <div className="mt-3 flex flex-wrap border-b border-border">
          {(
            [
              ["99", "Best est. max", !vol],
              ["82.5", "Heaviest", false],
              ["1,980", "Most volume", !!vol],
            ] as const
          ).map(([n, k, sel]) => (
            <span key={k} className={cn("-mb-px min-w-max flex-1 border-b-2 px-1 pb-2 pt-1 text-center", sel ? "border-foreground" : "border-transparent")}>
              <span className="block text-[1.1875rem] font-bold leading-tight">
                {n} <span className="text-[0.875rem] font-semibold text-muted-foreground">kg</span>
              </span>
              <span className={cn("block text-[0.875rem] font-medium", !sel && "text-muted-foreground")}>{k}</span>
            </span>
          ))}
        </div>
        <Seg
          small
          className="mt-3 [&>span]:gap-1 [&>span]:px-1 [&>.bg-foreground]:bg-foreground/15 [&>.bg-foreground]:text-foreground"
          on={1}
          options={["1M", "3M", ...["6M", "1Y", "All"].map((r) => <span key={r} className="flex items-center gap-1">{r} <Lock className="size-[13px]" /></span>)] as ReactNode[]}
        />
        {rest && (
          <>
            <Card className="mt-4 p-4">
              <p className="flex items-center gap-2 text-[1.125rem] font-bold">
                <Trophy className="size-[19px] text-achievement-strong" /> Bests by reps
              </p>
              <div className="mt-3 flex flex-wrap gap-x-6 gap-y-3">
                {[
                  ["5 reps", "80 kg", "30 Nov"],
                  ["6 reps", "82.5 kg", "14 Dec"],
                ].map(([a, b, c]) => (
                  <div key={a}>
                    <p className="text-[0.875rem] text-muted-foreground">{a}</p>
                    <p className="text-[1.1875rem] font-bold">{b}</p>
                    <p className="text-[0.875rem] text-muted-foreground">{c}</p>
                  </div>
                ))}
              </div>
            </Card>
            <Card className="mt-3 flex min-h-[56px] items-center px-4 py-2">
              <p className="flex-1 text-[1.0625rem] font-semibold">Weights for your level</p>
              <ChevronDown className="size-5 text-muted-foreground" />
            </Card>
            <Card className="mt-3 px-4 pb-1 pt-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <p className="text-[1.125rem] font-bold">Recent sessions</p>
                <p className="text-[0.875rem] text-muted-foreground">13 in all, 46 sets</p>
              </div>
              {[12, 11, 10, 9, 8].map((i, k) => (
                <div key={i} className={cn("flex min-h-[50px] items-center gap-2 py-2", k > 0 && "border-t border-border")}>
                  <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
                  <p className="min-w-max flex-1 text-[0.9375rem] text-muted-foreground">{D[i][0]}</p>
                  {i === BEST && <span className="text-[0.875rem] font-semibold text-achievement-strong">Best</span>}
                  <p className="text-[0.9375rem] font-semibold">{D[i][3]}</p>
                  </span>
                  <ChevronRight className="size-[18px] shrink-0 text-muted-foreground" />
                </div>
              ))}
            </Card>
          </>
        )}
      </div>
      {scroll > 0 && <div className="absolute inset-x-0 top-0 h-[60px] bg-gradient-to-b from-background from-80% to-transparent" />}
      <StatusBar />
    </div>
  );
}
/* One session so far: no line and no comparison to draw yet. */
export const SZone = () => (
  <div className="relative min-h-[852px] w-full overflow-hidden bg-background px-4 pt-[56px] text-foreground">
    <span className="chip-edge flex size-11 items-center justify-center rounded-full bg-card">
      <ChevronLeft className="size-[22px]" />
    </span>
    <div className="relative mt-3 flex min-h-[70px] items-center">
      <div className="flex-1">
        <h1 className="text-[1.9375rem] font-bold leading-tight">Bench Press</h1>
        <p className="text-[1rem] text-muted-foreground">Chest · barbell</p>
      </div>
      <Move id="bench-press" className="-mt-12 h-[96px] w-[126px]" />
    </div>
    <Seg small options={["Progress", "Form", "Leaderboard"]} on={0} className="mt-3 [&>span]:min-h-[38px]" />
    <p className="mt-5 text-[1rem] font-medium text-muted-foreground">Estimated max, 21 Dec</p>
    <p className="mt-0.5 flex flex-wrap items-baseline gap-1.5 text-[3.25rem] font-bold leading-none tabular-nums">
      74 <span className="text-[1.3125rem] font-semibold text-muted-foreground">kg</span>
    </p>
    <p className="mt-1.5 text-[1rem] text-muted-foreground">One session so far. Your next one starts the line.</p>
    <svg viewBox="0 0 361 140" className="mt-3 block w-full" fill="none">
      {[30, 75, 120].map((y) => (
        <path key={y} d={`M0 ${y}H361`} stroke="hsl(var(--border))" strokeDasharray="2 5" />
      ))}
      <path d="M40 75H345" stroke="hsl(var(--lifting))" strokeWidth="3" strokeDasharray="1 11" strokeLinecap="round" opacity=".45" />
      <circle cx="40" cy="75" r="9" fill="hsl(var(--lifting))" stroke="hsl(var(--foreground))" strokeWidth="3" />
    </svg>
    <Card className="mt-3 flex h-[62px] items-center gap-3 px-4">
      <div className="flex-1">
        <p className="text-[1.0625rem] font-semibold leading-snug">Push</p>
        <p className="text-[0.875rem] text-muted-foreground">Mon 21 Dec</p>
      </div>
      <p className="text-[1rem] font-bold">3 sets · 60 kg × 7</p>
      <ChevronRight className="size-5 text-muted-foreground" />
    </Card>
    <StatusBar />
  </div>
);
export const SZlast = () => <Page on={12} />;
export const SZpick = () => <Page on={7} />;
export const SZbest = () => <Page on={11} />;
export const SZvol = () => <Page on={7} vol />;
export const SZrest = () => <Page on={12} rest scroll={530} />;
export const SZbig = () => <Page on={7} rest />;
export const SZsmall = () => <Page on={7} h={693} />;
/* The moving picture: a finger along the line, let go, and it stays; then Latest. */
export const SZmove = () => {
  const t = useT();
  const A = 900,
    B = 3300,
    BACK = 5000;
  const smooth = (k: number) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
  const at = (ms: number) => 12 - 5 * smooth(Math.min(1, Math.max(0, (ms - A) / (B - A))));
  const on = t >= BACK ? 12 : Math.round(at(t));
  /* When this session was reached, and which came before it: the figure rolls from there. */
  let since = t;
  while (since > A && since > t - 700 && (since > BACK ? 12 : Math.round(at(since - 10))) === on && since !== BACK) since -= 10;
  const was = t >= BACK ? 7 : Math.min(12, on + 1);
  const back = spring(t - BACK);
  const x = t >= BACK ? X(7) + (X(12) - X(7)) * Math.min(1, back) : t >= B ? X(on) : X(at(t));
  const down = t >= A - 150 && t < B + 100;
  return (
    <div className="relative">
      <Page on={on} from={t < A ? undefined : was} s={t >= BACK ? back : spring(t - since)} x={x} />
      <span className="absolute size-[46px] rounded-full bg-foreground/25 ring-1 ring-foreground/40" style={{ left: 16 + x - 23, top: 420, opacity: down ? 1 : 0 }} />
    </div>
  );
};
