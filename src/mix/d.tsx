/** Mockup only: the weekly print, as the picture "Share your week" makes. Height is minutes trained. */
import { X } from "lucide-react";
import BrandMark from "@/components/ui/BrandMark";
import { LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import { Btn, StatusBar, Title } from "./kit";
import { ease, TALL, useT } from "./motion";

type S = [day: number, minutes: number, sport: "lift" | "run"];
/* Three runs and two lifts, 4 h 32 min, Friday a double. */
const WEEK: S[] = [[0, 52, "lift"], [2, 31, "run"], [4, 58, "lift"], [4, 47, "run"], [6, 84, "run"]];
const QUIET: S[] = [[1, 45, "lift"], [5, 28, "run"]];
const LIGHT = !document.documentElement.classList.contains("dark") && new URLSearchParams(location.search).get("t") === "light";
const total = (w: S[]) => {
  const m = w.reduce((a, s) => a + s[1], 0);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim() : `${m} min`;
};
const W = 329,
  N = 30;
/** Where a session stands: the middle of its day, two on one day side by side. */
function peaks(week: S[]) {
  const d = W / 7;
  return week.map(([day, min, sport], i) => {
    const same = week.filter((s) => s[0] === day);
    const at = same.length > 1 ? (week.filter((s, j) => s[0] === day && j < i).length ? 0.27 : -0.27) : 0;
    return { x: (day + 0.5 + at) * d, min, sport, w: same.length > 1 ? 6.6 : 8.6 };
  });
}
/** Lines back to front. The back one's peak is the session's minutes, on one
 *  scale for every card; the rest follow it down. */
function Print({ week, h = 236, up = 1, top = 90 }: { week: S[]; h?: number; up?: number; top?: number }) {
  const P = peaks(week);
  const floor = h - 86,
    room = floor - 26;
  const bg = LIGHT ? "#ffffff" : "#15141b";
  const ink = { lift: LIGHT ? "#5b45e0" : "#8f7cf7", run: LIGHT ? "#d8264f" : "#ff5a7c" };
  const base = LIGHT ? "#b9b6c6" : "#5d5a6d";
  const line = (k: number) => {
    const a = (1 - k / (N - 1)) ** 1.7;
    let p = "";
    for (let x = 0; x <= W; x += 1.5) {
      let y = floor + k * 2.75 + Math.sin(x / 23 + k * 0.16) * 0.9 + Math.sin(x / 9.4 - k * 0.2) * 0.3;
      for (const q of P) y -= (q.min / top) * room * a * up * Math.exp(-(((x - q.x) / (q.w * (1 + k * 0.034))) ** 2));
      p += `${p ? "L" : "M"}${x} ${y.toFixed(2)}`;
    }
    return p;
  };
  const stops = P.flatMap((q) => {
    const r = q.w * 2.3;
    return [[q.x - r, base], [q.x - r * 0.42, ink[q.sport]], [q.x + r * 0.42, ink[q.sport]], [q.x + r, base]] as [number, string][];
  }).sort((a, b) => a[0] - b[0]);
  return (
    <svg viewBox={`0 0 ${W} ${h}`} className="block w-full overflow-visible">
      <defs>
        <linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" x2={W} y1="0" y2="0">
          {stops.map(([x, c], i) => <stop key={i} offset={x / W} stopColor={c} />)}
        </linearGradient>
        <linearGradient id="fade" x1="0" x2="1"><stop offset="0" stopColor="#000" /><stop offset=".05" stopColor="#fff" /><stop offset=".95" stopColor="#fff" /><stop offset="1" stopColor="#000" /></linearGradient>
        <mask id="m"><rect x="0" y="-40" width={W} height={h + 40} fill="url(#fade)" /></mask>
      </defs>
      <g mask="url(#m)">
        {Array.from({ length: N }, (_, k) => {
          const d = line(k);
          return <path key={k} d={`${d}`} fill={bg} stroke="url(#g)" strokeWidth={k ? 0.9 : 1.5} strokeOpacity={k ? 0.95 - (k / N) * 0.62 : 1} />;
        })}
      </g>
      {P.map((q, i) => (
        <text key={i} x={q.x} y={floor - (q.min / top) * room - 9} textAnchor="middle" fontSize="13" fontWeight="600" fill={LIGHT ? "#17161c" : "#f3f3f5"} opacity={ease((up - 0.75) * 4, 1)}>
          {q.min}
        </text>
      ))}
    </svg>
  );
}
function Poster({ week, title, dates, up }: { week: S[]; title: [string, string]; dates: string; up?: number }) {
  const n = week.length;
  return (
    <div className={cn("relative overflow-hidden rounded-[22px] px-[16px] pb-[16px] pt-[16px]", LIGHT ? "bg-white text-[#17161c] shadow-[0_10px_34px_rgb(20_18_40/.12)]" : "bg-[#15141b] text-[#f3f3f5] shadow-[inset_0_0_0_1px_rgb(255_255_255/.08)]")}>
      <div className="flex items-center justify-between text-[0.8125rem]">
        <span className="flex items-center gap-1.5 text-[0.9375rem] font-bold"><BrandMark className="size-[18px]" /> Tropos</span>
        <span className="opacity-65">{dates}</span>
      </div>
      <Title size={33} className="mt-4 !text-inherit">{title[0]}<br />{title[1]}</Title>
      <div className="mt-6"><Print week={week} up={up} /></div>
      <div className="mt-2 grid grid-cols-7 text-center text-[0.8125rem] font-semibold">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i} className={week.some((s) => s[0] === i) ? "" : "opacity-45"}>{d}</span>)}
      </div>
      <div className={cn("mt-4 flex items-end justify-between border-t pt-3", LIGHT ? "border-black/10" : "border-white/10")}>
        <span className="flex items-center gap-3 text-[0.9375rem]">
          {(["lift", "run"] as const).map((s) => {
            const c = week.filter((x) => x[2] === s).length;
            const I = s === "lift" ? LiftIcon : RunIcon;
            return c ? <span key={s} className="flex items-center gap-1.5"><I className={cn("size-[17px]", s === "lift" ? "text-lifting" : "text-running")} />{c} {s}{c > 1 ? "s" : ""}</span> : null;
          })}
        </span>
        <span className="text-[1.0625rem] font-bold tabular-nums">{total(week)}</span>
      </div>
      <span className="sr-only">{n} sessions</span>
    </div>
  );
}
function Sheet({ week, title, dates, up = 1 }: { week: S[]; title: [string, string]; dates: string; up?: number }) {
  return (
    <div className="relative w-full overflow-hidden bg-black/70 text-foreground" style={TALL ? { minHeight: 852 } : { height: 852 }}>
      <StatusBar />
      <div className="absolute inset-x-0 bottom-0 top-[52px] rounded-t-[28px] bg-background px-[16px] pt-2 shadow-[inset_0_1px_0_rgb(255_255_255/.1)]">
        <span className="mx-auto block h-[5px] w-[38px] rounded-full bg-foreground/30" />
        <div className="mt-3 flex items-center justify-between">
          <h1 className="text-[1.25rem] font-bold">Share your week</h1>
          <span className="flex size-[36px] items-center justify-center rounded-full bg-muted text-muted-foreground"><X className="size-[18px]" /></span>
        </div>
        <div className="mt-4"><Poster week={week} title={title} dates={dates} up={up} /></div>
        <p className="mt-3.5 text-center text-[0.9375rem] text-muted-foreground">Each peak is a session, as tall as its minutes.</p>
        <div className="absolute inset-x-[16px] bottom-[34px]"><Btn>Share</Btn></div>
      </div>
    </div>
  );
}
export const SDweek = () => {
  const t = useT();
  return <Sheet week={WEEK} title={["A double", "on Friday"]} dates="14–20 December" up={t < 0 ? 1 : ease(t - 350, 900)} />;
};
export const SDquiet = () => <Sheet week={QUIET} title={["Two", "sessions"]} dates="21–27 December" />;
