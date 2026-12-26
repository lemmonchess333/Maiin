/** Mockup only: Finding GPS (study 84), ours and theirs together. */
import type { ReactNode } from "react";
import { ChevronRight, MapPinOff, Play, X } from "lucide-react";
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
/* The circle is the accuracy, drawn to the map: it tightens as the signal does. */
function Place({ m, found = 0, beat = 0.45, y }: { m: number | null; found?: number; beat?: number; y: number }) {
  const r = m === null ? 0 : (m * 1.9) * (1 - found) + 22 * found;
  return (
    <span className="absolute left-1/2" style={{ top: y }}>
      {m === null &&
        [56, 40, 26].map((x, i) => (
          <span key={x} className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-running" style={{ width: 2 * x, height: 2 * x, opacity: 0.25 + 0.25 * i }} />
        ))}
      {m !== null && found < 1 && (
        <span
          className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-running"
          style={{ width: 2 * r * (1 + beat * 0.55), height: 2 * r * (1 + beat * 0.55), opacity: 0.45 * (1 - beat) * (1 - found) }}
        />
      )}
      {m !== null && <span className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-running/80 bg-running/20" style={{ width: 2 * r, height: 2 * r }} />}
      {m !== null && (
        <span
          className="absolute -left-3 -top-3 size-[24px] rounded-full border-[4px] border-white bg-running shadow-[0_2px_8px_rgb(0_0_0/.4)]"
          style={{ opacity: 0.55 + 0.45 * found, transform: `scale(${0.8 + 0.3 * found})` }}
        />
      )}
    </span>
  );
}
function Screen({ m, found, beat, off, children, h = 852, min }: { m: number | null; found?: number; beat?: number; off?: boolean; children: ReactNode; h?: number; min?: number }) {
  /* You are in the middle of the map that shows, whatever the phone. */
  const y = h < 750 ? 146 : 236;
  return (
    <div className="relative w-full overflow-hidden bg-background text-foreground" style={{ height: h }}>
      <img src={light() ? bright : dark} alt="" className={cn("absolute left-1/2 top-0 w-[500px] max-w-none -translate-x-1/2", (off || m === null) && "opacity-40 grayscale")} style={{ marginTop: y - 236 }} />
      <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-background/80 to-transparent" />
      <StatusBar />
      {off ? (
        <span className="absolute left-1/2 top-[196px] flex size-[76px] -translate-x-1/2 items-center justify-center rounded-full bg-card shadow-lg">
          <MapPinOff className="size-8 text-muted-foreground" />
        </span>
      ) : (
        <Place m={m} found={found} beat={beat} y={y} />
      )}
      <span className="chip-edge absolute left-4 top-[56px] flex size-11 items-center justify-center rounded-full bg-card">
        <X className="size-[21px]" />
      </span>
      <div className="absolute inset-x-0 bottom-0 rounded-t-[28px] bg-background px-4 pb-[26px] pt-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/.12),0_-10px_30px_rgb(0_0_0/.18)]" style={{ minHeight: min }}>
        {/* The map's credit stays on every map. */}
        <span className="absolute -top-9 left-4 flex size-[22px] items-center justify-center rounded-full bg-foreground text-[15px] font-bold leading-none text-background">i</span>
        <span className="mx-auto mb-4 block h-[5px] w-10 rounded-full bg-muted-foreground/45" />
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
const Under = ({ children }: { children: ReactNode }) => <p className="mt-2 text-center text-[15px] leading-snug text-muted-foreground">{children}</p>;
const CLOCK = "Time starts now, distance once GPS finds you.";
const Tread = ({ last = true }: { last?: boolean }) => <Row lead={<Disc tone="run" I={TreadmillIcon} />} title="On a treadmill" go last={last} />;
const NoGps = () => <Row lead={<Disc tone="run" I={MapPinOff} />} title="Track without GPS" sub="Time now, type the distance in after" go />;
type P = { h?: number };
const Early = ({ m = 45, beat, late = 0, h, title = "Finding GPS" }: P & { m?: number | null; beat?: number; late?: number; title?: string }) => (
  <Screen m={m} beat={beat} h={h}>
    <Title right={<Signal m={m} />}>{title}</Title>
    <Words tip="Stand in the open, away from buildings." />
    <Btn kind={late ? "run" : "quiet"} className="mt-5">
      <Play className="size-[17px] fill-current" /> Start now
    </Btn>
    <Under>{CLOCK}</Under>
    <Card className="mt-4">
      {late > 0 && <NoGps />}
      <Tread />
    </Card>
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
      <NoGps />
      <Tread />
    </Card>
  </Screen>
);
export const SGsmall = () => <Early late={1} title="Still looking" h={693} />;
/* The moving picture: 45 m, 26 m, then a fix. */
export const SGmove = () => {
  const t = useT();
  const A = 1500,
    B = 2700;
  const m = t < A ? 45 : t < B ? 45 - 19 * spring(t - A) : 26 - 14 * spring(t - B);
  const f = spring(t - B);
  const beat = (Math.max(0, t) % 1400) / 1400;
  if (t < B) return <Early m={m} beat={beat} />;
  const go = ease(t - B, 200);
  return (
    <Screen m={m} found={f} beat={1} min={341}>
      <Title right={<Signal m={m} />}>GPS found</Title>
      <p className="mt-2.5 text-[17px] font-medium leading-snug">Go. Your run has started.</p>
      <div className="mt-9 flex" style={{ opacity: go, transform: `translateY(${12 * (1 - go)}px)` }}>
        {[
          [`0:0${Math.min(9, Math.max(0, Math.floor((t - B) / 1000)))}`, "Time"],
          ["0.00", "km"],
          ["–:––", "/km"],
        ].map(([v, n]) => (
          <div key={n} className="flex-1 text-center">
            <p className="text-[40px] font-bold leading-none tabular-nums">{v}</p>
            <p className="mt-1.5 text-[15px] text-muted-foreground">{n}</p>
          </div>
        ))}
      </div>
    </Screen>
  );
};
