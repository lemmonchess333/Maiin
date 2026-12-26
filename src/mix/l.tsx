/** Mockup only: Load the bar (study 81), ours and theirs together, with the
    owner's refinements of 26 December. */
import type { CSSProperties, ReactNode } from "react";
import { ChevronDown, Minus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Btn, Card, H, Move, Seg, StatusBar } from "./kit";
import { press, spring, useT } from "./motion";

const light = () => !document.documentElement.classList.contains("dark");
/* The colours competition plates are painted, so the drawing matches a rack. */
const RING: Record<string, string> = { "25": "#D9505F", "20": "#5B86EE", "15": "#E2B04A", "10": "#4FB286" };
const ring = (k: string) => (k === "5" ? (light() ? "#F4F4F8" : "#DCDCE4") : (RING[k] ?? (light() ? "#74747f" : "#8E8E99")));
/* The white plate's grey edge, so it stands off a white card. */
const EDGE = "#7f7f8c";
const edged = (k: string) => k === "5" && light();
const SIZE: Record<string, [number, number]> = { "25": [136, 36], "20": [136, 32], "15": [112, 28], "10": [92, 24], "5": [74, 21], "2.5": [56, 13], "1.25": [44, 10] };
const INK: Record<string, string> = { "5": "#111", "15": "#111" };
const GAP = 2;

/* Where each plate sits, out from the collar. `into` is the share of the way
   in the newest plate is; the plates outside it move over as it lands. */
function stack(side: string[], fresh: number, into: number) {
  const w = side.reduce((n, k) => n + SIZE[k][1] + GAP, 0);
  const by = Math.min(1, 103 / w);
  let x = 0;
  return side.map((k, i) => {
    const own = SIZE[k][1] * by;
    const at = i === fresh ? x + (1 - into) * 34 : x;
    x += (own + GAP) * (i === fresh ? into : 1);
    return { k, w: own, at };
  });
}
function Plate({ k, w, style, flip }: { k: string; w: number; style: CSSProperties; flip?: boolean }) {
  const h = SIZE[k][0];
  return (
    <span
      className="absolute flex items-center justify-center rounded-[5px] font-bold"
      style={{
        height: h,
        width: w,
        top: 70 - h / 2,
        color: INK[k] ?? "#fff",
        fontSize: SIZE[k][1] > 20 ? 15 : 0,
        background: `linear-gradient(to bottom, rgb(255 255 255 / .26) 0, rgb(255 255 255 / .05) 16%, rgb(255 255 255 / 0) 44%, rgb(0 0 0 / .2) 100%), linear-gradient(${flip ? 90 : 270}deg, rgb(0 0 0 / .3) 0, rgb(0 0 0 / .16) 14%, transparent 15%), ${ring(k)}`,
        boxShadow: `inset 0 0 0 ${edged(k) ? `1.5px ${EDGE}` : ".5px rgb(0 0 0 / .35)"}, ${flip ? "" : "-"}2px 1px 4px rgb(0 0 0 / ${light() ? 0.18 : 0.42})`,
        ...style,
      }}
    >
      {k}
    </span>
  );
}
const STEEL = "linear-gradient(to bottom, #6f6f7a 0, #f3f3f7 30%, #c4c4cd 52%, #7b7b86 82%, #5d5d67 100%)";
const SLEEVE = 118;
function Barbell({ side, fresh = -1, into = 1 }: { side: string[]; fresh?: number; into?: number }) {
  const at = stack(side, fresh, into);
  const show = Math.min(1, into * 3);
  return (
    <div className="relative mx-auto mt-4 h-[140px] w-full max-w-[353px]">
      {/* The grip, with its knurling, and the two thicker sleeves. */}
      <span className="absolute top-1/2 h-[10px] -translate-y-1/2" style={{ left: SLEEVE, right: SLEEVE, background: STEEL }} />
      <span
        className="absolute top-1/2 h-[10px] -translate-y-1/2 opacity-30"
        style={{ left: SLEEVE + 18, right: SLEEVE + 18, background: "repeating-linear-gradient(60deg, #33333b 0 .7px, transparent .7px 2.6px), repeating-linear-gradient(-60deg, #33333b 0 .7px, transparent .7px 2.6px)" }}
      />
      {[0, 1].map((r) => (
        <span key={r}>
          <span className="absolute top-1/2 h-[17px] -translate-y-1/2 rounded-[4px]" style={{ [r ? "right" : "left"]: 0, width: SLEEVE, background: STEEL }} />
          {at.map((p, i) => (
            <Plate
              key={p.k + i}
              k={p.k}
              w={p.w}
              flip={!r}
              style={{ [r ? "right" : "left"]: SLEEVE - 12 - p.at - p.w, opacity: i === fresh ? show : 1, zIndex: i === fresh ? 0 : 1 }}
            />
          ))}
          <span className="absolute top-1/2 h-[32px] w-[11px] -translate-y-1/2 rounded-[4px]" style={{ [r ? "right" : "left"]: SLEEVE - 11, background: STEEL, boxShadow: "inset 0 0 0 .5px rgb(0 0 0 / .4)" }} />
        </span>
      ))}
    </div>
  );
}
/* Each digit turns to its new value; the ones that stay, stay. */
export function Roll({ from, to, s }: { from: string; to: string; s: number }) {
  return (
    <span className="inline-flex tabular-nums">
      {[...to].map((c, i) =>
        /\d/.test(c) && /\d/.test(from[i] ?? "") && c !== from[i] ? (
          <span key={i} className="relative inline-block h-[1em] overflow-hidden">
            <span className="invisible">{c}</span>
            <span className="absolute inset-x-0 top-0 flex flex-col text-center" style={{ transform: `translateY(${-(+from[i] + (+c - +from[i]) * s)}em)` }}>
              {[..."0123456789"].map((d) => (
                <span key={d} className="h-[1em]">
                  {d}
                </span>
              ))}
            </span>
          </span>
        ) : (
          <span key={i}>{c}</span>
        )
      )}
    </span>
  );
}

/* The workout stays behind the sheet, as it does in the app. */
function Behind() {
  return (
    <div className="absolute inset-0 px-4 pt-[52px]">
      <p className="text-[20px] font-bold">Push A</p>
      <div className="mt-2 flex gap-2.5">
        {["bench-press", "overhead-press", "incline-db-press", "rope-tricep-pushdown", "lateral-raise"].map((x, i) => (
          <span key={x} className={cn("flex size-[62px] shrink-0 items-center justify-center rounded-2xl", !i && "bg-card")}>
            <Move id={x} className="size-12" />
          </span>
        ))}
      </div>
    </div>
  );
}
const WARM: [string, string[]][] = [
  ["20 kg × 10", []],
  ["40 kg × 5", ["10"]],
  ["60 kg × 3", ["20"]],
];
function Dot({ k }: { k: string }) {
  return <span className="size-3 shrink-0 rounded-full" style={{ background: ring(k), boxShadow: edged(k) ? `inset 0 0 0 1.5px ${EDGE}` : undefined }} />;
}
/* An outline in the plate's colour, filled with a tint of it under the finger. */
function Add({ k, down = 0 }: { k: string; down?: number }) {
  return (
    <span
      className="flex size-[46px] items-center justify-center rounded-full text-[15px] font-bold"
      style={{
        border: `4px solid ${edged(k) ? "#d9d9e1" : ring(k)}`,
        boxShadow: edged(k) ? `0 0 0 1px ${EDGE}, inset 0 0 0 1px ${EDGE}` : undefined,
        background: `color-mix(in srgb, ${ring(k)} ${Math.round(down * 34)}%, hsl(var(--card)))`,
        transform: `scale(${1 - down * 0.05})`,
      }}
    >
      {k}
    </span>
  );
}
const Kg = ({ size }: { size: number }) => (
  <span className="ml-1.5 font-medium text-muted-foreground/75" style={{ fontSize: size }}>
    kg
  </span>
);
const by = (d: string) => (
  <>
    <b className="font-semibold">{d}</b> <span className="text-muted-foreground">than your 82 kg target</span>
  </>
);

type Bar = { label: string; kg: string; was?: string; note: ReactNode; side: string[]; fresh?: number; into?: number; changed?: number; warm?: boolean; act: string; down?: [string, number]; h?: number; narrow?: boolean; short?: boolean };
function Load({ label, kg, was, note, side, fresh = -1, into = 1, changed = 0, warm, act, down, h = 852, narrow, short }: Bar) {
  const names = [...new Set(side)];
  return (
    <div className="relative w-full overflow-hidden bg-background text-foreground" style={{ height: h }}>
      <StatusBar />
      <Behind />
      <div className="absolute inset-0 z-30 bg-black/65" />
      <div className="absolute inset-x-0 bottom-0 z-40 rounded-t-[28px] bg-background px-4 pt-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/.12)]" style={{ top: short ? 50 : warm ? 62 : 136 }}>
        <span className="mx-auto block h-[5px] w-10 rounded-full bg-muted-foreground/45" />
        <div className="mt-2.5 flex h-9 items-center">
          {warm ? (
            /* Scrolled to the warm-ups, the weight stays in the heading. */
            <div className="flex-1">
              <p className="text-[21px] font-bold leading-none">
                {kg}
                <Kg size={15} />
              </p>
              <p className="mt-1 text-[14px] leading-none">{note}</p>
            </div>
          ) : (
            <h1 className="flex-1 text-[22px] font-bold leading-none">Load the bar</h1>
          )}
          <span className="flex size-9 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <X className="size-[19px]" strokeWidth={2.4} />
          </span>
        </div>
        <div className={cn("absolute inset-x-0 bottom-[90px] overflow-hidden px-4", warm ? "top-[68px] border-t border-border" : "top-[58px]")}>
          <div style={warm ? { transform: "translateY(-124px)" } : undefined}>
            <div className={cn("text-center", short ? "mt-1" : "mt-3")}>
              <p className="text-[16px] text-muted-foreground">{label}</p>
              <p className={cn("mt-0.5 font-bold", short ? "text-[46px] leading-none" : "text-[60px] leading-none")}>
                {was ? <Roll from={was} to={kg} s={into} /> : kg}
                <Kg size={24} />
              </p>
              <p className="mt-1.5 text-[16px]">{note}</p>
            </div>
            <div className={short ? "-my-[20px] scale-[.76]" : undefined}>
              <Barbell side={side} fresh={fresh} into={into} />
            </div>
            <div className="mt-4 flex items-center justify-between">
              <h2 className="whitespace-nowrap text-[20px] font-bold leading-tight">On each side</h2>
              <Seg small options={narrow ? ["20 kg", "15 kg"] : ["20 kg bar", "15 kg bar"]} on={0} className="[&>span]:h-[32px] [&>span]:text-[14px]" />
            </div>
            <div className="mt-2.5 flex">
              {names.map((k, i) => {
                const s = side.indexOf(k) === fresh ? Math.min(1, Math.max(0, into)) : 1;
                return (
                  <span key={k} className="min-w-0 overflow-visible" style={{ flex: `${s} 1 0`, opacity: s, marginLeft: i ? 8 * s : 0 }}>
                    <span className="surface-flat flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-card text-[17px] font-bold">
                      <Dot k={k} /> {side.filter((x) => x === k).length > 1 && `${side.filter((x) => x === k).length} × `}
                      {k}
                      <Minus className="size-4 shrink-0 text-muted-foreground" />
                    </span>
                  </span>
                );
              })}
            </div>
            <H
              className="!mt-4"
              right={
                <span className="flex gap-4 font-medium">
                  {changed > 0 && <span style={{ opacity: changed }}>Reset</span>}
                  <span>Clear{narrow ? "" : " bar"}</span>
                </span>
              }
            >
              Add to both sides
            </H>
            <div className={narrow ? "grid grid-cols-4 justify-items-center gap-y-2.5" : "flex justify-between"}>
              {["25", "20", "15", "10", "5", "2.5", "1.25"].map((k) => (
                <Add key={k} k={k} down={down?.[0] === k ? down[1] : 0} />
              ))}
            </div>
            <Card className="mt-4 px-4">
              <div className="flex h-[52px] items-center">
                <p className="flex-1 text-[17px] font-semibold">Warm-up sets</p>
                <span className="flex items-center gap-1.5 text-[15px] text-muted-foreground">
                  3 sets <ChevronDown className={cn("size-[18px]", warm && "rotate-180")} />
                </span>
              </div>
              {warm &&
                WARM.map(([t, plates]) => (
                  <div key={t} className="flex h-[50px] items-center border-t border-border text-[17px]">
                    <span className="flex-1 font-semibold">{t}</span>
                    {plates.length ? (
                      plates.map((k) => (
                        <span key={k} className="flex items-center gap-2 text-[16px]">
                          <Dot k={k} /> {k} each side
                        </span>
                      ))
                    ) : (
                      <span className="text-[16px] text-muted-foreground">Bar only</span>
                    )}
                  </div>
                ))}
            </Card>
          </div>
        </div>
        <div className="absolute inset-x-0 bottom-0 bg-background px-4 pb-[26px] pt-3">
          <Btn>{act}</Btn>
        </div>
      </div>
    </div>
  );
}
const NEAR = { label: "Closest you can load", kg: "82.5", note: by("0.5 kg more"), side: ["25", "5", "1.25"], act: "Use 82.5 kg" };
const OWN = { label: "On the bar", kg: "87.5", note: by("5.5 kg more"), side: ["25", "5", "2.5", "1.25"], changed: 1, act: "Use 87.5 kg" };
export const SLnear = () => <Load {...NEAR} />;
export const SLwarm = () => <Load {...NEAR} warm />;
export const SLown = () => <Load {...OWN} />;
export const SLpress = () => <Load {...NEAR} down={["2.5", 1]} />;
export const SLheavy = () => <Load label="On the bar" kg="180" note={<span className="text-muted-foreground">Exactly your target</span>} side={["25", "25", "25", "5"]} act="Done" />;
export const SLsmall = () => <Load {...NEAR} narrow short h={693} />;
export const SLse = () => <Load {...NEAR} short h={667} />;
/* The moving picture: a finger on 2.5 at 700 ms, off at 820. */
export const SLmove = () => {
  const t = useT();
  const s = spring(t - 820);
  const down: [string, number] = ["2.5", press(t, 700, 820)];
  if (t < 820) return <Load {...NEAR} down={down} />;
  return <Load {...OWN} was="82.5" fresh={2} into={s} changed={Math.min(1, (t - 820) / 150)} down={down} />;
};
