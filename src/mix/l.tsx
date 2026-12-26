/** Mockup only: Load the bar (study 81), ours and theirs together. */
import type { ReactNode } from "react";
import { ChevronDown, Minus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Btn, Card, H, Move, Seg, StatusBar } from "./kit";

/* The colours competition plates are painted, so the drawing matches a rack. */
const light = () => !document.documentElement.classList.contains("dark");
const grey = () => (light() ? "#74747f" : "#8E8E99");
const ring = (k: string) => (k === "5" ? (light() ? "#B6B6C2" : "#D7D7DF") : (RING[k] ?? grey()));
const RING: Record<string, string> = {
  "25": "#D9505F",
  "20": "#5B86EE",
  "15": "#E2B04A",
  "10": "#4FB286",
};
const SIZE: Record<string, [number, number]> = {
  "25": [136, 38],
  "20": [136, 32],
  "15": [112, 28],
  "10": [92, 24],
  "5": [72, 21],
  "2.5": [56, 13],
  "1.25": [44, 10],
};
const INK: Record<string, string> = { "5": "#111", "15": "#111" };

function Plate({ k, flip, by = 1 }: { k: string; flip?: boolean; by?: number }) {
  const h = SIZE[k][0],
    w = SIZE[k][1] * by;
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-[6px] font-bold"
      style={{
        height: h,
        width: w,
        color: INK[k] ?? "#fff",
        background: `linear-gradient(${flip ? 270 : 90}deg, transparent 0 80%, rgb(0 0 0 / .26) 80%), ${ring(k)}`,
        fontSize: SIZE[k][1] > 20 ? 15 : 0,
        ...(flip ? { paddingLeft: 4 } : { paddingRight: 4 }),
      }}
    >
      {k}
    </span>
  );
}
function Barbell({ side }: { side: string[] }) {
  /* A heavy stack narrows to stay on the bar, as ours does. */
  const by = Math.min(1, 122 / side.reduce((n, k) => n + SIZE[k][1] + 3, 0));
  const steel = "linear-gradient(to bottom, #8a8a95, #e9e9ef 45%, #7d7d88)";
  return (
    <div className="relative mt-4 flex h-[140px] items-center justify-between px-[26px]">
      <span className="absolute inset-x-1 top-1/2 h-[13px] -translate-y-1/2 rounded-full" style={{ background: steel }} />
      <div className="relative flex items-center gap-[3px]">
        {[...side].reverse().map((k, i) => (
          <Plate key={i} k={k} by={by} />
        ))}
        <span className="h-[30px] w-[11px] rounded-[4px] bg-[#7d7d89]" />
      </div>
      <div className="relative flex items-center gap-[3px]">
        <span className="h-[30px] w-[11px] rounded-[4px] bg-[#7d7d89]" />
        {side.map((k, i) => (
          <Plate key={i} k={k} flip by={by} />
        ))}
      </div>
    </div>
  );
}

/* The workout stays behind the sheet, as it does in the app. */
function Behind() {
  return (
    <div className="absolute inset-0 px-4 pt-[52px]">
      <p className="text-[20px] font-bold">Push A</p>
      <div className="mt-2 flex gap-2.5">
        {["bench-press", "overhead-press", "incline-db-press", "rope-tricep-pushdown", "lateral-raise"].map((x, i) => (
          <span key={x} className={cn("flex size-[62px] items-center justify-center rounded-2xl", !i && "bg-card")}>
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
  return <span className="size-3 shrink-0 rounded-full" style={{ background: ring(k) }} />;
}

function Load({ label, kg, note, side, changed, warm, act }: { label: string; kg: string; note: ReactNode; side: string[]; changed?: boolean; warm?: boolean; act: string }) {
  return (
    <div className="relative h-[852px] w-[393px] overflow-hidden bg-background text-foreground">
      <StatusBar />
      <Behind />
      <div className="absolute inset-0 z-30 bg-black/65" />
      <div className="absolute inset-x-0 bottom-0 z-40 rounded-t-[28px] bg-background px-4 pt-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/.12)]" style={{ top: warm ? 62 : 136 }}>
        <span className="mx-auto block h-[5px] w-10 rounded-full bg-muted-foreground/45" />
        <div className="mt-2.5 flex h-9 items-center">
          <h1 className="flex-1 text-[22px] font-bold leading-none">Load the bar</h1>
          <span className="flex size-9 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <X className="size-[19px]" strokeWidth={2.4} />
          </span>
        </div>
        <div className="absolute inset-x-0 bottom-[90px] top-[58px] overflow-hidden px-4">
        <div style={warm ? { transform: "translateY(-98px)" } : undefined}>
          <div className="mt-3 text-center">
            <p className="text-[16px] text-muted-foreground">{label}</p>
            <p className="mt-0.5 text-[60px] font-bold leading-none">
              {kg}
              <span className="ml-1.5 text-[24px] font-medium text-muted-foreground">kg</span>
            </p>
            <p className="mt-1.5 text-[16px]">{note}</p>
          </div>
          <Barbell side={side} />
          <div className="mt-4 flex items-center justify-between">
            <h2 className="text-[20px] font-bold leading-tight">On each side</h2>
            <Seg small options={["20 kg bar", "15 kg bar"]} on={0} className="[&>span]:h-[32px] [&>span]:text-[14px]" />
          </div>
          <div className="mt-2.5 flex gap-2">
            {[...new Set(side)].map((k) => (
              <span key={k} className="surface-flat flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-full bg-card text-[17px] font-bold">
                <Dot k={k} /> {side.filter((x) => x === k).length > 1 && `${side.filter((x) => x === k).length} × `}
                {k}
                <Minus className="size-4 text-muted-foreground" />
              </span>
            ))}
          </div>
          <H
            className="!mt-4"
            right={
              <span className="flex gap-4 font-medium">
                {changed && <span>Reset</span>}
                <span>Clear bar</span>
              </span>
            }
          >
            Add to both sides
          </H>
          <div className="flex justify-between">
            {["25", "20", "15", "10", "5", "2.5", "1.25"].map((k) => (
              <span key={k} className="flex size-[46px] items-center justify-center rounded-full bg-card text-[15px] font-bold" style={{ border: `4px solid ${ring(k)}` }}>
                {k}
              </span>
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
const by = (d: string) => (
  <>
    <b className="font-semibold">{d}</b> <span className="text-muted-foreground">than your 82 kg target</span>
  </>
);
const NEAR = { label: "Closest you can load", kg: "82.5", note: by("0.5 kg more"), side: ["25", "5", "1.25"], act: "Use 82.5 kg" };
export const SLnear = () => <Load {...NEAR} />;
export const SLwarm = () => <Load {...NEAR} warm />;
export const SLown = () => <Load label="On the bar" kg="87.5" note={by("5.5 kg more")} side={["25", "5", "2.5", "1.25"]} changed act="Use 87.5 kg" />;
export const SLheavy = () => <Load label="On the bar" kg="180" note={<span className="text-muted-foreground">Exactly your target</span>} side={["25", "25", "25", "5"]} act="Done" />;
