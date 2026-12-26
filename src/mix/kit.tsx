/** Mockup only: the shared parts of the 27 best-of-both screens. */
import type { ComponentType, CSSProperties, ReactNode } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { foodArtUrl } from "@/lib/foodArt";
import type { FoodArtKind } from "@/lib/foodArt.data";
import {
  CarbsIcon,
  FatIcon,
  ProteinIcon,
} from "@/components/icons/TroposIcons";
import {
  FoodTabIcon,
  HomeTabIcon,
  ProgressTabIcon,
  SocialTabIcon,
  TrainTabIcon,
} from "@/components/icons/TabIcons";

export type Tone =
  | "lift"
  | "run"
  | "food"
  | "water"
  | "warn"
  | "ok"
  | "plain";
export const TINT: Record<Tone, string> = {
  lift: "bg-lifting/15 text-lifting-strong",
  run: "bg-running/15 text-running-strong",
  food: "bg-nutrition/15 text-nutrition-strong",
  water: "bg-teal/15 text-teal",
  warn: "bg-warning/15 text-warning-strong",
  ok: "bg-success/15 text-success-strong",
  plain: "bg-muted text-foreground",
};
type Icon = ComponentType<{ className?: string; strokeWidth?: number }>;

export function StatusBar({ onPhoto }: { onPhoto?: boolean }) {
  return (
    <div
      className={cn(
        "absolute inset-x-0 top-0 z-30 flex h-[50px] items-center justify-between px-8 pt-1 text-[17px] font-semibold",
        onPhoto && "text-white"
      )}
    >
      <span>9:41</span>
      <span className="flex items-center gap-1.5">
        <svg width="18" height="12" viewBox="0 0 18 12" fill="currentColor">
          <rect x="0" y="8" width="3" height="4" rx="1" />
          <rect x="5" y="5" width="3" height="7" rx="1" />
          <rect x="10" y="2.5" width="3" height="9.5" rx="1" />
          <rect x="15" y="0" width="3" height="12" rx="1" />
        </svg>
        <svg width="26" height="13" viewBox="0 0 26 13" fill="none">
          <rect
            x=".5"
            y=".5"
            width="22"
            height="12"
            rx="3.5"
            stroke="currentColor"
            opacity=".45"
          />
          <rect x="2" y="2" width="19" height="9" rx="2" fill="currentColor" />
          <path d="M24 4.5v4c.8-.3 1.4-1.1 1.4-2s-.6-1.700-1.400-2Z" fill="currentColor" opacity=".5" />
        </svg>
      </span>
    </div>
  );
}

export function Page({
  children,
  tab,
  foot,
  photo,
  className,
}: {
  children: ReactNode;
  tab?: number;
  foot?: ReactNode;
  photo?: boolean;
  className?: string;
}) {
  return (
    <div className="relative h-[852px] w-[393px] overflow-hidden bg-background text-foreground">
      <StatusBar onPhoto={photo} />
      <div className={cn("relative h-full px-4", !photo && "pt-[54px]", className)}>
        {children}
      </div>
      {foot && (
        <div className="absolute inset-x-0 bottom-0 z-10 bg-background px-4 pt-3 pb-[26px]">
          {foot}
        </div>
      )}
      {tab !== undefined && <TabBar active={tab} />}
    </div>
  );
}

const TABS = [
  ["Home", HomeTabIcon],
  ["Train", TrainTabIcon],
  ["Food", FoodTabIcon],
  ["Social", SocialTabIcon],
  ["Progress", ProgressTabIcon],
] as const;
export function TabBar({ active }: { active: number }) {
  return (
    <div className="absolute inset-x-4 bottom-[14px] z-20">
      <div className="bottom-nav-frost flex rounded-full p-[5px]">
        {TABS.map(([name, I], i) => (
          <div
            key={name}
            className={cn(
              "relative flex flex-1 flex-col items-center gap-0.5 py-[7px] text-[12px] font-medium",
              i === active ? "font-semibold" : "text-muted-foreground"
            )}
          >
            {i === active && (
              <span className="bottom-nav-pill bottom-nav-lens absolute inset-0 rounded-full" />
            )}
            <span className="relative">
              <I active={i === active} className="size-[22px]" />
            </span>
            <span className="relative">{name}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Head({
  title,
  close,
  right,
}: {
  title: string;
  close?: boolean;
  right?: ReactNode;
}) {
  const I = close ? X : ChevronLeft;
  return (
    <div className="mb-3 flex h-11 items-center gap-2">
      <I className="-ml-1 size-6 shrink-0" />
      <h1 className="flex-1 text-[24px] font-bold leading-none">{title}</h1>
      {right}
    </div>
  );
}

export function H({
  children,
  right,
  className,
}: {
  children: ReactNode;
  right?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mt-5 mb-2.5 flex items-baseline justify-between", className)}>
      <h2 className="text-[20px] font-bold leading-tight">{children}</h2>
      {right && <span className="text-[15px] text-muted-foreground">{right}</span>}
    </div>
  );
}

export function Card({
  children,
  className,
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div style={style} className={cn("surface-flat rounded-[20px] bg-card", className)}>
      {children}
    </div>
  );
}

export function Disc({
  tone = "plain",
  I,
  className,
}: {
  tone?: Tone;
  I: Icon;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "flex size-[42px] shrink-0 items-center justify-center rounded-full",
        TINT[tone],
        className
      )}
    >
      <I className="size-[21px]" strokeWidth={2} />
    </span>
  );
}

export function Row({
  lead,
  title,
  sub,
  right,
  go,
  last,
  className,
}: {
  lead?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  right?: ReactNode;
  go?: boolean;
  last?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-3 pl-3.5", className)}>
      {lead}
      <div
        className={cn(
          "flex min-h-[60px] flex-1 items-center gap-2 py-2 pr-3.5",
          !last && "border-b border-border"
        )}
      >
        <div className="min-w-0 flex-1">
          <p className="text-[17px] font-semibold leading-snug">{title}</p>
          {sub && <p className="text-[14px] leading-snug text-muted-foreground">{sub}</p>}
        </div>
        {right}
        {go && <ChevronRight className="size-5 shrink-0 text-muted-foreground" />}
      </div>
    </div>
  );
}

/** Theirs: the full pill. */
export function Btn({
  children,
  kind = "main",
  className,
  style,
}: {
  children: ReactNode;
  kind?: "main" | "quiet" | "food" | "run" | "text";
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      style={style}
      className={cn(
        "flex h-[52px] items-center justify-center gap-2 rounded-full text-[17px] font-semibold",
        kind === "main" && "bg-foreground text-background",
        kind === "quiet" && "chip-edge bg-muted text-foreground",
        kind === "food" && "bg-nutrition-fill text-white",
        kind === "run" && "bg-running-fill text-white",
        kind === "text" && "h-11 text-muted-foreground",
        className
      )}
    >
      {children}
    </div>
  );
}

/** Theirs: the chosen option is the foreground colour. */
export function Seg({
  options,
  on,
  className,
  small,
}: {
  options: ReactNode[];
  on: number;
  className?: string;
  small?: boolean;
}) {
  return (
    <div className={cn("flex flex-wrap rounded-[24px] bg-muted p-1 track-cut", className)}>
      {options.map((o, i) => (
        <span
          key={i}
          className={cn(
            "flex flex-1 items-center justify-center whitespace-nowrap rounded-full font-semibold",
            small ? "min-h-[34px] px-3 text-[0.9375rem]" : "min-h-[42px] text-[1rem]",
            i === on ? "bg-foreground text-background" : "text-muted-foreground"
          )}
        >
          {o}
        </span>
      ))}
    </div>
  );
}

export function Pill({
  children,
  tone = "plain",
  className,
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3.5 text-[15px] font-semibold",
        TINT[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

export function Big({ n, unit, className }: { n: string; unit?: string; className?: string }) {
  return (
    <p className={cn("flex items-baseline gap-1.5 text-[46px] font-bold leading-none", className)}>
      {n}
      {unit && <span className="text-[20px] font-medium text-muted-foreground">{unit}</span>}
    </p>
  );
}

export function Stats({ items, className }: { items: [string, string, string?][]; className?: string }) {
  return (
    <div className={cn("flex", className)}>
      {items.map(([k, v, u]) => (
        <div key={k} className="flex-1">
          <p className="text-[14px] text-muted-foreground">{k}</p>
          <p className="text-[20px] font-bold leading-tight">
            {v}
            {u && <span className="ml-1 text-[14px] font-medium text-muted-foreground">{u}</span>}
          </p>
        </div>
      ))}
    </div>
  );
}

export function Macros({
  p,
  c,
  f,
  left,
  bars,
  className,
}: {
  p: string;
  c: string;
  f: string;
  left?: boolean;
  bars?: [number, number, number];
  className?: string;
}) {
  const L = [
    ["Protein", p, ProteinIcon],
    ["Carbs", c, CarbsIcon],
    ["Fat", f, FatIcon],
  ] as const;
  return (
    <div className={cn("flex gap-3.5", className)}>
      {L.map(([k, v, I], i) => (
        <div key={k} className="flex-1">
          <p className="flex items-center gap-1 text-[14px] font-medium">
            <I className="size-[15px] text-muted-foreground" />
            {k}
          </p>
          <p className="text-[19px] font-bold leading-snug">
            {v}
            <span className="text-[14px] font-medium text-muted-foreground">
              g{left && " left"}
            </span>
          </p>
          {bars && (
            <span className="mt-0.5 block h-1 overflow-hidden rounded-full bg-muted track-cut">
              <span className="block h-full rounded-full bg-nutrition" style={{ width: `${bars[i]}%` }} />
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

const pt = (cx: number, cy: number, r: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
};
const arc = (r: number, from: number, to: number) =>
  `M${pt(100, 100, r, from)}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${pt(100, 100, r, to)}`;

/** Ours: the dial with its marks and the dot at today's figure. */
export function Dial({
  size,
  share,
  children,
  w = 13,
  ticks,
}: {
  size: number;
  share: number;
  children: ReactNode;
  w?: number;
  ticks?: boolean;
}) {
  const A = -138,
    B = 138,
    at = A + (B - A) * share,
    r = 93 - w / 2;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size * 0.9 }}>
      <svg viewBox="0 0 200 180" className="absolute inset-0 h-full w-full" fill="none" strokeLinecap="round">
        <path d={arc(r, A, B)} stroke="hsl(var(--muted-foreground) / .27)" strokeWidth={w} />
        <path d={arc(r, A, at)} stroke="hsl(var(--nutrition))" strokeWidth={w} />
        {ticks &&
          Array.from({ length: 25 }, (_, i) => {
            const d = A + ((B - A) * i) / 24;
            return (
              <path
                key={i}
                d={`M${pt(100, 100, r - w / 2 - 6, d)}L${pt(100, 100, r - w / 2 - (i % 6 === 0 ? 11 : 8), d)}`}
                stroke="hsl(var(--muted-foreground))"
                strokeWidth={i % 6 === 0 ? 1.6 : 1}
                opacity={i % 6 === 0 ? 0.8 : 0.4}
              />
            );
          })}
        <circle
          cx={pt(100, 100, r, at).split(" ")[0]}
          cy={pt(100, 100, r, at).split(" ")[1]}
          r={w / 3.6}
          fill="hsl(var(--background))"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center pt-[4%]">{children}</div>
    </div>
  );
}

const BASE = import.meta.env.BASE_URL;
export function Move({ id, className }: { id: string; className?: string }) {
  return <img src={`${BASE}form-art/${id}.webp`} alt="" className={cn("object-contain", className)} />;
}
export function Food({ kind, className }: { kind: FoodArtKind; className?: string }) {
  return (
    <span className={cn("flex size-[46px] shrink-0 items-center justify-center rounded-xl bg-muted", className)}>
      <img src={foodArtUrl(kind)} alt="" className="h-full w-full object-contain p-0.5" />
    </span>
  );
}

/** Ours: the wide heavy italic, and the photograph under it. */
export function Title({ children, size = 50, className }: { children: ReactNode; size?: number; className?: string }) {
  return (
    <p
      className={cn("text-white", className)}
      style={{
        fontFamily: '"Archivo Cover", var(--font-sans)',
        fontStyle: "italic",
        fontWeight: 900,
        fontSize: size,
        lineHeight: 0.98,
        letterSpacing: "-0.02em",
      }}
    >
      {children}
    </p>
  );
}
export function Photo({
  src,
  h,
  pos = "50% 30%",
  children,
  fade = "240 10% 6%",
  className,
}: {
  src: string;
  h: number;
  pos?: string;
  children?: ReactNode;
  fade?: string;
  className?: string;
}) {
  return (
    <div className={cn("relative -mx-4 overflow-hidden", className)} style={{ height: h }}>
      <img src={src} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: pos }} />
      <div
        className="absolute inset-0"
        style={{
          background: `linear-gradient(to top, hsl(${fade}) 0, hsl(${fade} / .82) 22%, hsl(${fade} / .35) 46%, hsl(${fade} / 0) 64%), linear-gradient(to bottom, hsl(${fade} / .62) 0, hsl(${fade} / 0) 26%)`,
        }}
      />
      {children}
    </div>
  );
}
export function Round({ I, className }: { I: Icon; className?: string }) {
  return (
    <span
      className={cn(
        "flex size-11 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md",
        className
      )}
    >
      <I className="size-[21px]" />
    </span>
  );
}
export function Tick({ on, square }: { on?: boolean; square?: boolean }) {
  return (
    <span
      className={cn(
        "flex size-[26px] shrink-0 items-center justify-center border-2",
        square ? "rounded-lg" : "rounded-full",
        on ? "border-foreground bg-foreground text-background" : "border-muted-foreground/60"
      )}
    >
      {on && (
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="m3 7.5 2.600 2.600L11 4.500" />
        </svg>
      )}
    </span>
  );
}
export function Switch({ on, held }: { on?: boolean; held?: boolean }) {
  return (
    <span
      className={cn(
        "flex h-[30px] w-[50px] shrink-0 items-center rounded-full p-[3px]",
        on ? "justify-end bg-foreground" : "bg-muted-foreground/45",
        held && "opacity-45"
      )}
    >
      <span className={cn("size-[24px] rounded-full", on ? "bg-background" : "bg-white")} />
    </span>
  );
}
export function Face({ who, className }: { who: string; className?: string }) {
  const url = new URL(`./assets/face-${who}.jpg`, import.meta.url).href;
  return <img src={url} alt="" className={cn("size-[42px] shrink-0 rounded-full object-cover", className)} />;
}
export function Bars({ v, tone }: { v: number[]; tone: string }) {
  return (
    <span className="flex h-[38px] items-end gap-[4px]">
      {v.map((x, i) => (
        <span
          key={i}
          className={cn("w-[7px] rounded-full", x ? tone : "bg-muted-foreground/30")}
          style={{ height: `${Math.max(14, x)}%` }}
        />
      ))}
    </span>
  );
}
