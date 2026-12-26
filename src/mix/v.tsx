/** Mockup only: Location privacy (study 89), ours and theirs together.
    What it says is what the code does (`applyPrivacyZones`, and the save in
    RunSummary): every part of a run inside a zone is taken out before the
    run is saved, a run that only passes through included. */
import type { ReactNode } from "react";
import { ChevronLeft, EyeOff, Lock, MapPin, Pencil, Plus, Route, Shield, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import pts from "./assets/points.json";
import dark from "./assets/zone-dark.jpg";
import bright from "./assets/zone-light.jpg";
import { Btn, Card, Seg, StatusBar, Switch } from "./kit";
import { ease, spring, useT } from "./motion";

const light = () => !document.documentElement.classList.contains("dark");
const MPP = 5.5; /* metres to the point, as the map was drawn */
const DEG = 111194.9;
type P = { lat: number; lon: number };
const at = pts[0] as P;
/* Every 10 m of the run, in points from its start. */
const TRACE = (pts as P[]).flatMap((p, i, all) => {
  const q = all[i - 1];
  const xy = (o: P): [number, number] => [((o.lon - at.lon) * Math.cos((at.lat * Math.PI) / 180) * DEG) / MPP, (-(o.lat - at.lat) * DEG) / MPP];
  if (!q) return [xy(p)];
  const [a, b] = [xy(q), xy(p)];
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
  return Array.from({ length: n }, (_, k): [number, number] => [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n]);
});
function lines(r: number, cx: number, cy: number) {
  const out = { kept: "", cut: "" };
  let was: boolean | null = null;
  for (const [x, y] of TRACE) {
    const inside = Math.hypot(x - cx, y - cy) <= r;
    out[inside ? "cut" : "kept"] += `${inside === was ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    was = inside;
  }
  return out;
}
/* `move` is how far the map has been dragged under the zone. */
function Zone({ m, y, h, move = [0, 0] }: { m: number; y: number; h: number; move?: [number, number] }) {
  const r = m / MPP;
  const { kept, cut } = lines(r, -move[0], -move[1]);
  return (
    <div className="absolute inset-x-0 top-0 overflow-hidden" style={{ height: h }}>
      <img src={light() ? bright : dark} alt="" className="absolute max-w-none" style={{ width: 720, left: `calc(50% - 360px + ${move[0]}px)`, top: y - 374 + move[1] }} />
      <svg className="absolute left-1/2 top-0 overflow-visible" width="1" height="1" style={{ transform: `translate(0, ${y}px)` }} fill="none" strokeLinecap="round" strokeLinejoin="round">
        <circle r={r} fill="hsl(var(--background))" fillOpacity={light() ? 0.5 : 0.45} />
        <g transform={`translate(${move[0]} ${move[1]})`}>
          <path d={kept} stroke="hsl(var(--running))" strokeWidth="5" />
          <path d={cut} stroke="hsl(var(--running))" strokeWidth="4" strokeDasharray=".1 8" opacity=".75" />
        </g>
        <circle r={r} fill="hsl(var(--foreground))" fillOpacity=".07" stroke="hsl(var(--foreground))" strokeWidth="2.5" />
        <circle r="7" fill="hsl(var(--foreground))" stroke="hsl(var(--background))" strokeWidth="3" />
      </svg>
    </div>
  );
}
const SIZES = [200, 500, 750, 1000];
const NAME = ["200 m", "500 m", "750 m", "1 km"];
const Fact = ({ I, children }: { I: typeof Lock; children: ReactNode }) => (
  <p className="flex gap-3 text-[15px] leading-snug">
    <I className="mt-px size-[19px] shrink-0 text-muted-foreground" />
    <span>{children}</span>
  </p>
);
function New({ on, m = SIZES[on], h = 852, move, hint = 1 }: { on: number; m?: number; h?: number; move?: [number, number]; hint?: number }) {
  const short = h < 750;
  return (
    <div className="relative w-full overflow-hidden bg-background text-foreground" style={{ height: h }}>
      <Zone m={m} y={short ? 142 : 226} h={short ? 360 : 520} move={move} />
      <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-background/80 to-transparent" />
      <StatusBar />
      <span className="chip-edge absolute left-4 top-[56px] flex size-11 items-center justify-center rounded-full bg-card">
        <X className="size-[21px]" />
      </span>
      <span className="chip-edge absolute right-4 top-[59px] flex h-[38px] items-center gap-2 rounded-full bg-card px-3.5 text-[14px] font-semibold">
        <Lock className="size-[16px]" /> Only you see this map
      </span>
      <div className="absolute inset-x-0 bottom-0 z-10 px-4 pb-[26px] pt-2.5">
        <span className="absolute inset-0 -z-10 rounded-t-[28px] bg-background shadow-[inset_0_1px_0_rgb(255_255_255/.12)]" />
        <span className="pointer-events-none absolute inset-x-0 -top-14 -z-20 h-20 bg-gradient-to-t from-background/75 to-transparent dark:from-background" />
        <span className="absolute -top-9 left-4 flex size-[22px] items-center justify-center rounded-full bg-foreground text-[15px] font-bold leading-none text-background">i</span>
        <span className="chip-edge absolute -top-[46px] left-1/2 flex h-[34px] -translate-x-1/2 items-center whitespace-nowrap rounded-full bg-card px-3.5 text-[14px] font-medium" style={{ opacity: hint }}>
          Drag the map to move it
        </span>
        <span className="mx-auto mb-3 block h-[5px] w-10 rounded-full bg-muted-foreground/45" />
        <div className="flex items-center gap-2.5">
          <MapPin className="size-[24px] text-muted-foreground" />
          <h1 className="flex-1 text-[27px] font-bold leading-none">Home</h1>
          <span className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Pencil className="size-[18px]" />
          </span>
        </div>
        <p className="mt-3 text-[16px] font-bold">Hide everything within</p>
        <Seg options={NAME} on={on} className="mt-2" />
        <div className="mt-4 space-y-2.5">
          <Fact I={Route}>Any part of a run in the circle is removed, even if you’re just passing through.</Fact>
          <Fact I={EyeOff}>It’s gone before the run is saved, so you won’t see it either. Your distance and time still count.</Fact>
        </div>
        <Btn className="mt-5">Save {NAME[on]} zone</Btn>
      </div>
    </div>
  );
}
export const SVnew = () => <New on={1} />;
export const SVbig = () => <New on={3} />;
export const SVsmallest = () => <New on={0} />;
export const SVsmall = () => <New on={1} h={693} />;

const Thumb = ({ m, move, k = (20 * MPP) / m }: { m: number; move: [number, number]; k?: number }) => (
  <span className="relative block size-[56px] shrink-0 overflow-hidden rounded-[14px]">
    {/* Each zone fills its own picture, whatever its size. */}
    <span className="absolute left-0 top-0 block origin-top-left" style={{ width: 56 / k, height: 56 / k, transform: `scale(${k})` }}>
      <Zone m={m} y={28 / k} h={56 / k} move={move} />
    </span>
  </span>
);
export const SVlist = () => (
  <div className="relative h-[852px] w-full overflow-hidden bg-background px-4 pt-[56px] text-foreground">
    <StatusBar />
    <div className="relative flex h-11 items-center">
      <span className="flex items-center gap-1 text-[16px] font-medium text-muted-foreground">
        <ChevronLeft className="-ml-1.5 size-6" /> Settings
      </span>
      <p className="absolute inset-x-0 text-center text-[17px] font-bold">Social &amp; privacy</p>
    </div>
    <h2 className="mb-2.5 mt-5 text-[22px] font-bold">Routes</h2>
    <Card className="flex items-center gap-4 p-4">
      <div className="flex-1">
        <p className="text-[17px] font-semibold leading-snug">Hide the first and last 200 m</p>
        <p className="mt-1 text-[15px] leading-snug text-muted-foreground">On runs you share and files you export. Your own map keeps them.</p>
      </div>
      <Switch on />
    </Card>
    <h3 className="mt-6 text-[18px] font-bold">Privacy zones</h3>
    <p className="mb-3 mt-1 text-[15px] leading-snug text-muted-foreground">Places removed from every run, before it’s saved.</p>
    <Card>
      {(
        [
          ["Home", 500, [0, 0]],
          ["Work", 200, [96, 118]],
        ] as [string, number, [number, number]][]
      ).map(([n, m, move], i) => (
        <div key={n} className="flex items-center gap-3.5 pl-3">
          <Thumb m={m} move={move} />
          <div className={cn("flex min-h-[80px] flex-1 items-center pr-2", i === 0 && "border-b border-border")}>
            <div className="flex-1">
              <p className="text-[17px] font-semibold leading-snug">{n}</p>
              <p className="text-[15px] text-muted-foreground">Everything within {m} m</p>
            </div>
            <span className="flex size-11 items-center justify-center text-muted-foreground">
              <Trash2 className="size-[20px]" />
            </span>
          </div>
        </div>
      ))}
    </Card>
    <Btn kind="quiet" className="mt-3">
      <Plus className="size-[19px]" /> Add a zone
    </Btn>
    <h2 className="mb-2.5 mt-7 text-[22px] font-bold">People</h2>
    <Card className="flex items-center gap-3.5 p-4">
      <Shield className="size-[22px] text-muted-foreground" />
      <div className="flex-1">
        <p className="text-[17px] font-semibold leading-snug">Blocked users</p>
        <p className="text-[15px] text-muted-foreground">Manage users you’ve blocked</p>
      </div>
      <span className="chip-edge flex h-11 items-center rounded-full bg-muted px-4 text-[15px] font-semibold">Show</span>
    </Card>
  </div>
);
/* The moving picture: 1 km, then the map dragged under the zone. */
export const SVmove = () => {
  const t = useT();
  const A = 1000,
    B = 2300,
    C = 3500;
  const m = 500 + 500 * spring(t - A) - 500 * spring(t - B);
  const d = ease(t - C, 900);
  return <New on={t >= A && t < B ? 3 : 1} m={m} move={[-52 * d, 60 * d]} hint={1 - ease(t - C, 200)} />;
};
