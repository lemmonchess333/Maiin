/** Mockup only: Finding GPS (study 84), ours and theirs together. */
import type { ReactNode } from "react";
import { Flag, LocateFixed, Lock, MapPinOff, Pause, Pin, Play, RotateCw, X } from "lucide-react";
import { TreadmillIcon } from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import dark from "./assets/gps-dark.png";
import bright from "./assets/gps-light.png";
import { Btn, Card, Disc, Row, StatusBar } from "./kit";
import { ease, spring, useT } from "./motion";

const light = () => !document.documentElement.classList.contains("dark");
/* Ours: one red bar over 30 m, two amber to 30, green from 15. */
const lit = (m: number | null) => (m === null ? 0 : m > 30 ? 1 : m > 15 ? 2 : m > 8 ? 3 : 4);
const TONE = ["", "bg-destructive", "bg-warning", "bg-success", "bg-success"];
function Signal({ m }: { m: number | null }) {
  const n = lit(m);
  return (
    <span className="flex items-end gap-2">
      <span className="flex items-end gap-[3px]">
        {[8, 12, 16, 20].map((h, i) => (
          <span key={h} className={cn("w-[6px] rounded-[2px]", i < n ? TONE[n] : "bg-muted-foreground/30")} style={{ height: h }} />
        ))}
      </span>
      {m !== null && <span className="text-[17px] font-semibold leading-none tabular-nums text-muted-foreground">±{Math.round(m)} m</span>}
    </span>
  );
}
/* The circle is always the real accuracy, drawn to the map, and eases from one
   reading to the next. The breathing is round the dot and never the circle,
   and with no position there are neutral rings and no dot at all. */
function Place({ m, found = 0, beat = 0.45, pulse = 0, y }: { m: number | null; found?: number; beat?: number; pulse?: number; y: number }) {
  if (m === null)
    return (
      <span className="absolute left-1/2" style={{ top: y }}>
        {[0, 1, 2].map((i) => {
          const at = (beat + i / 3) % 1;
          return (
            <span
              key={i}
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed border-foreground"
              style={{ width: 50 + 110 * at, height: 50 + 110 * at, opacity: 0.5 * (1 - at) }}
            />
          );
        })}
        <LocateFixed className="absolute size-8 -translate-x-1/2 -translate-y-1/2 text-foreground/80" />
      </span>
    );
  const r = m * 1.9 * (1 - found) + 22 * found;
  const breath = 0.5 - 0.5 * Math.cos(2 * Math.PI * beat);
  return (
    <span className="absolute left-1/2" style={{ top: y }}>
      <span className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-running/80 bg-running/20" style={{ width: 2 * r, height: 2 * r, opacity: 1 - found * 0.35 }} />
      <span className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-running" style={{ width: 30 + 16 * breath, height: 30 + 16 * breath, opacity: (0.34 - 0.18 * breath) * (1 - found) }} />
      {pulse > 0 && pulse < 1 && (
        <span className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-running" style={{ width: 24 + 96 * pulse, height: 24 + 96 * pulse, opacity: 0.9 * (1 - pulse) }} />
      )}
      <span className="absolute -left-3 -top-3 size-[24px] rounded-full border-[4px] border-white bg-running shadow-[0_2px_8px_rgb(0_0_0/.4)]" style={{ transform: `scale(${0.85 + 0.2 * found})` }} />
    </span>
  );
}
function Screen({ m, found, beat, pulse, off, children, h = 852, min, live = 0 }: { m: number | null; found?: number; beat?: number; pulse?: number; live?: number; off?: boolean; children: ReactNode; h?: number; min?: number }) {
  /* You are in the middle of the map that shows, whatever the phone. */
  const y = (h < 750 ? 132 : 224) - 40 * live;
  return (
    <div className="relative w-full overflow-hidden bg-background text-foreground" style={{ height: h }}>
      <img src={light() ? bright : dark} alt="" className={cn("absolute left-1/2 top-0 w-[500px] max-w-none -translate-x-1/2", (off || m === null) && "opacity-40 grayscale")} style={{ marginTop: y - 252 }} />
      <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-background/80 to-transparent" />
      <StatusBar />
      {off ? (
        <span className="absolute left-1/2 top-[196px] flex size-[76px] -translate-x-1/2 items-center justify-center rounded-full bg-card shadow-lg">
          <MapPinOff className="size-8 text-muted-foreground" />
        </span>
      ) : (
        <Place m={m} found={found} beat={beat} pulse={pulse} y={y} />
      )}
      <span className="chip-edge absolute left-4 top-[56px] flex size-11 items-center justify-center rounded-full bg-card" style={{ opacity: 1 - live }}>
        <X className="size-[21px]" />
      </span>
      <div className="absolute inset-x-0 bottom-0 z-10 px-4 pb-[26px] pt-2.5" style={{ minHeight: min }}>
        <span className="absolute inset-0 rounded-t-[28px] bg-background shadow-[inset_0_1px_0_rgb(255_255_255/.12)]" style={{ zIndex: -1 }} />
        {/* The map runs into the sheet; the roads stay clear above it. */}
        <span className="pointer-events-none absolute inset-x-0 -top-14 h-20 bg-gradient-to-t from-background/75 to-transparent dark:from-background" style={{ zIndex: -1 }} />
        {/* The map's credit stays on every map. */}
        <span className="absolute -top-9 left-4 flex size-[22px] items-center justify-center rounded-full bg-foreground text-[15px] font-bold leading-none text-background">i</span>
        <span className="relative mx-auto mb-4 block h-[5px] w-10 rounded-full bg-muted-foreground/45" />
        {children}
      </div>
    </div>
  );
}
const Title = ({ children, right }: { children: ReactNode; right?: ReactNode }) => (
  <div className="flex items-end justify-between">
    <h1 className="text-[29px] font-bold leading-none">{children}</h1>
    {right}
  </div>
);
function Words({ tip }: { tip: string }) {
  return (
    <>
      <p className="mt-2.5 text-[17px] font-medium leading-snug">Your run starts by itself when GPS finds you.</p>
      <p className="mt-0.5 text-[16px] leading-snug text-muted-foreground">{tip}</p>
    </>
  );
}
const Under = ({ children }: { children: ReactNode }) => <p className="mt-2 text-center text-[14px] leading-snug text-muted-foreground">{children}</p>;
const CLOCK = "Time starts now. Distance starts when GPS connects.";
const Tread = ({ last = true }: { last?: boolean }) => <Row lead={<Disc tone="run" I={TreadmillIcon} />} title="On a treadmill" sub="Record an indoor run." go last={last} />;
const NoGps = ({ last = true }: { last?: boolean }) => <Row lead={<Disc tone="run" I={MapPinOff} />} title="Track without GPS" sub="Record time and enter distance afterwards." go last={last} />;
/* The 15-second option opens into room that was kept for it from the start,
   under the choice that was there, so nothing on the sheet ever moves. */
const ROW = 79;
function Ways({ late }: { late: number }) {
  return (
    <div className="mt-4" style={{ minHeight: 62 + ROW }}>
      <Card className="overflow-hidden" style={{ height: 62 + ROW * late }}>
        <Tread last={late === 0} />
        <div style={{ opacity: late }}>{late > 0 && <NoGps />}</div>
      </Card>
    </div>
  );
}
type P = { h?: number };
const Early = ({ m = 45, beat, late = 0, h, title = "Finding GPS" }: P & { m?: number | null; beat?: number; late?: number; title?: string }) => (
  <Screen m={m} beat={beat} h={h}>
    <Title right={<Signal m={m} />}>{title}</Title>
    <Words tip="Stand in the open, away from buildings." />
    <div className="relative mt-5">
      <Btn kind="quiet">
        <Play className="size-[17px] fill-current" /> Start now
      </Btn>
      <Btn kind="run" className="absolute inset-0" style={{ opacity: late }}>
        <Play className="size-[17px] fill-current" /> Start now
      </Btn>
    </div>
    <Under>{CLOCK}</Under>
    <Ways late={late} />
  </Screen>
);
export const SGearly = () => <Early />;
export const SGnone = () => <Early m={null} />;
export const SGlate = () => <Early late={1} title="Still looking" />;
export const SGoff = () => (
  <Screen m={null} off>
    <Title>Location is off for Tropos</Title>
    <p className="mt-2.5 text-[17px] leading-snug text-muted-foreground">Turn it on in Settings and this run records your route, distance and pace.</p>
    <Btn className="mt-5">Open Settings</Btn>
    <Card className="mt-4">
      <NoGps last={false} />
      <Tread />
    </Card>
  </Screen>
);
export const SGsmall = () => <Early late={1} title="Still looking" h={693} />;
/* Our live run, as it is today: the sheet grows into it on the same map. */
function Live({ secs, show }: { secs: number; show: number }) {
  const six = [
    ["0.00", "km"],
    ["–:––", "Pace /km"],
    ["–:––", "Average"],
    ["–:––", "Last km"],
    ["0", "Climb"],
    ["0", "kcal"],
  ];
  return (
    <div style={{ opacity: show }}>
      <p className="text-center text-[88px] font-bold leading-none tabular-nums text-running">0:0{secs}</p>
      <p className="mt-2 flex items-center justify-center gap-1.5 text-[15px] text-muted-foreground">
        <Pin className="size-4" /> Time
      </p>
      <div className="mt-4 grid grid-cols-3 gap-y-3 text-center">
        {six.map(([v, n]) => (
          <span key={n}>
            <span className="block text-[29px] font-bold leading-none tabular-nums">{v}</span>
            <span className="mt-1 block text-[14px] text-muted-foreground">{n}</span>
          </span>
        ))}
      </div>
      <div className="mt-5 flex gap-2.5">
        {(
          [
            [Lock, "Lock"],
            [RotateCw, "Lap"],
            [Flag, "Finish"],
          ] as const
        ).map(([I, n]) => (
          <span key={n} className="chip-edge flex h-[50px] flex-1 items-center justify-center gap-2 rounded-full bg-card text-[16px] font-semibold">
            <I className="size-[18px]" /> {n}
          </span>
        ))}
      </div>
      <Btn className="mt-3 !h-[58px]">
        <Pause className="size-5 fill-current" /> Pause
      </Btn>
    </div>
  );
}
/* The moving picture: 45 m, 26 m, a fix, and into the run. */
const ME = 398;
export const SGmove = () => {
  const t = useT();
  const A = 1500,
    B = 2700,
    C = 3350;
  const m = t < A ? 45 : t < B ? 45 - 19 * spring(t - A) : 26 - 14 * spring(t - B);
  const beat = (Math.max(0, t) % 1600) / 1600;
  if (t < B) return <Early m={m} beat={beat} />;
  const live = spring(t - C);
  return (
    <Screen m={m} found={spring(t - B)} beat={beat} pulse={ease(t - B, 600)} live={live} min={ME + (456 - ME) * live}>
      {t < C ? (
        <>
          <Title right={<Signal m={m} />}>GPS found</Title>
          <p className="mt-2.5 text-[17px] font-medium leading-snug">Go. Your run has started.</p>
        </>
      ) : (
        <Live secs={Math.min(9, Math.floor((t - B) / 1000))} show={ease(t - C, 260)} />
      )}
    </Screen>
  );
};
export const SGlive = () => (
  <Screen m={9} found={1} live={1} min={456}>
    <Live secs={8} show={1} />
  </Screen>
);
/* 15 seconds: only the colour changes, and the new row opens below. */
export const SGturn = () => {
  const t = useT();
  const s = spring(t - 1200);
  return <Early beat={(Math.max(0, t) % 1600) / 1600} late={t < 1200 ? 0 : Math.min(1, s)} title={t < 1200 ? "Finding GPS" : "Still looking"} />;
};
