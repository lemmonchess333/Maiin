/** Mockup only: When saving goes wrong (study 87), ours and theirs together. */
import type { ReactNode } from "react";
import { Check, ChevronRight, CloudAlert, CloudUpload, RefreshCw, WifiOff, X } from "lucide-react";
import { BodyWeightIcon, RunIcon } from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import { Page, Shell } from "./f";
import { Home } from "./h";
import { Dock, DONE } from "./k";
import { Btn, Card, Food } from "./kit";
import { ease, spring, useT } from "./motion";

/* One line, one tap, whatever is waiting: the detail is in the sheet. */
type Kind = "offline" | "waiting" | "failed" | "back";
const LINE: Record<Kind, [typeof WifiOff, ReactNode, string]> = {
  offline: [WifiOff, <><b>Offline</b> · 2 saved on this phone</>, "text-foreground"],
  waiting: [CloudUpload, <><b>Syncing 1 change</b> · saved on this phone</>, "text-foreground"],
  failed: [CloudAlert, <><b>2 couldn’t sync</b> · saved on this phone</>, "text-warning-strong"],
  back: [Check, <b>Back online</b>, "text-success-strong"],
};
export function Line({ kind, top = 54, up = 1, glass }: { kind: Kind; top?: number; up?: number; glass?: boolean }) {
  const [I, words, tone] = LINE[kind];
  return (
    <div className="absolute inset-x-0 z-20 flex justify-center" style={{ top, transform: `translateY(${(1 - up) * -14}px)`, opacity: Math.min(1, Math.max(0, up)) }}>
      <span className={cn("flex h-[38px] items-center gap-2 whitespace-nowrap rounded-full pl-3 pr-2.5 text-[14px] font-medium", glass ? "border border-white/12 bg-black/60 text-white" : "chip-edge bg-card")}>
        <I className={cn("size-[18px]", glass && kind !== "failed" ? "text-white" : tone)} strokeWidth={2.3} />
        <span>{words}</span>
        {kind === "back" ? <span className="w-1" /> : <ChevronRight className="size-4 opacity-70" />}
      </span>
    </div>
  );
}
function Item({ lead, title, sub, right, last, done = 0 }: { lead: ReactNode; title: string; sub: string; right?: ReactNode; last?: boolean; done?: number }) {
  return (
    <div className="flex items-center gap-3 pl-3.5">
      {lead}
      <div className={cn("flex min-h-[64px] flex-1 items-center gap-3 pr-3.5", !last && "border-b border-border")}>
        <div className="min-w-0 flex-1">
          <p className="text-[17px] font-semibold leading-snug">{title}</p>
          <p className="text-[14px] leading-snug text-muted-foreground">{done > 0.5 ? "Synced" : sub}</p>
        </div>
        {done > 0 ? (
          <span className="flex size-[26px] items-center justify-center rounded-full bg-success text-background" style={{ transform: `scale(${done})` }}>
            <Check className="size-4" strokeWidth={3.2} />
          </span>
        ) : (
          right
        )}
      </div>
    </div>
  );
}
const Run = () => (
  <span className="flex size-[46px] shrink-0 items-center justify-center rounded-xl bg-running/15 text-running-strong">
    <RunIcon className="size-[23px]" />
  </span>
);
const Scale = () => (
  <span className="flex size-[46px] shrink-0 items-center justify-center rounded-xl bg-muted">
    <BodyWeightIcon className="size-[21px]" />
  </span>
);
const Label = ({ children, right }: { children: ReactNode; right?: string }) => (
  <div className="mb-2 mt-4 flex items-baseline justify-between px-1">
    <h2 className="text-[16px] font-bold">{children}</h2>
    {right && <span className="text-[14px] text-muted-foreground">{right}</span>}
  </div>
);
function Sheet({ title, sub, children, foot, up = 1 }: { title: ReactNode; sub: string; children: ReactNode; foot: ReactNode; up?: number }) {
  return (
    <>
      <div className="absolute inset-0 z-40 bg-black/65" style={{ opacity: Math.min(1, Math.max(0, up)) }} />
      <div className="absolute inset-x-0 bottom-0 z-50 rounded-t-[28px] bg-background px-4 pb-6 pt-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/.12)]" style={{ transform: `translateY(${(1 - up) * 104}%)` }}>
        <span className="absolute inset-x-0 top-full h-10 bg-background" />
        <span className="mx-auto mb-2.5 block h-[5px] w-10 rounded-full bg-muted-foreground/45" />
        <div className="flex items-start gap-3">
          <div className="flex-1 pt-1">
            <h1 className="text-[23px] font-bold leading-[1.15]">{title}</h1>
            <p className="mt-1 text-[15px] text-muted-foreground">{sub}</p>
          </div>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <X className="size-[19px]" strokeWidth={2.4} />
          </span>
        </div>
        {children}
        <div className="mt-5">{foot}</div>
      </div>
    </>
  );
}
const KEEP = <p className="mt-3 text-center text-[14px] text-muted-foreground">Keep Tropos installed until these sync.</p>;
function Failed({ a = 0, b = 0, c = 0, busy, up, turn = 0 }: { a?: number; b?: number; c?: number; busy?: boolean; up?: number; turn?: number }) {
  const all = c > 0.5;
  return (
    <Sheet
      up={up}
      title={all ? "Everything’s synced" : "2 changes couldn’t sync"}
      sub={all ? "Safe in your account" : "They’re saved on this phone"}
      foot={
        <>
          <Btn>
            {!all && <RefreshCw className="size-[18px]" style={{ transform: `rotate(${turn}deg)` }} />}
            {all ? "Done" : busy ? "Trying…" : "Try again"}
          </Btn>
          <div style={{ opacity: all ? 0 : 1 }}>{KEEP}</div>
        </>
      }
    >
      <Label>Couldn’t sync</Label>
      <Card>
        <Item lead={<Run />} title="Easy run, 5.0 km" sub="Today 18:32" done={a} right={<CloudAlert className="size-[21px] text-warning-strong" />} />
        <Item lead={<Food kind="plate" />} title="Salmon and rice" sub="Today 13:05 · 600 kcal" done={b} right={<CloudAlert className="size-[21px] text-warning-strong" />} last />
      </Card>
      <Label right={all ? undefined : "Goes by itself"}>Waiting</Label>
      <Card>
        <Item lead={<Scale />} title="Weight, 82.1 kg" sub="Today 07:02" done={c} right={<CloudUpload className="size-[21px] text-muted-foreground" />} last />
      </Card>
    </Sheet>
  );
}
const on = (top: ReactNode, rest?: { dock?: ReactNode; over?: ReactNode; lift?: number }) => (
  <Shell top={top} lift={rest?.lift ?? 40} dock={rest?.dock}>
    <Page />
  </Shell>
);
const With = ({ kind, children }: { kind: Kind; children: ReactNode }) => (
  <div className="relative overflow-hidden">
    {on(<Line kind={kind} />)}
    {children}
  </div>
);
export const SNline = () => on(<Line kind="failed" />);
export const SNoff = () => on(<Line kind="offline" />);
export const SNwait = () => on(<Line kind="waiting" />);
export const SNback = () => on(<Line kind="back" />);
export const SNboth = () => on(<Line kind="offline" />, { dock: <Dock b={DONE} /> });
export const SNhome = () => <Home over={<Line kind="offline" top={104} glass />} />;
export const SNsheet = () => (
  <With kind="failed">
    <Failed />
  </With>
);
export const SNrefused = () => (
  <With kind="failed">
    <Sheet title="1 change can’t be saved" sub="Trying again won’t help this one" foot={<Btn>Keep it for now</Btn>}>
      <div className="mt-4">
        <Card>
          <Item lead={<Food kind="bowl" />} title="Overnight oats" sub="Today 07:10 · 365 kcal" right={<span className="flex h-11 items-center text-[15px] font-semibold text-destructive-strong">Discard…</span>} last />
        </Card>
      </div>
      <p className="mt-3 px-1 text-[15px] leading-snug text-muted-foreground">Discarding removes it from this phone for good. You can log the meal again.</p>
    </Sheet>
  </With>
);
/* The moving picture: Try again, each one ticks off, and the sheet goes. */
export const SNmove = () => {
  const t = useT();
  const GO = 1200,
    A = 1900,
    B = 2300,
    C = 2700,
    AWAY = 4100;
  const gone = t >= AWAY;
  return (
    <div className="relative overflow-hidden">
      {on(<Line kind="failed" up={gone ? 0 : 1} />, { lift: 40 * (1 - ease(t - AWAY - 150, 260)) })}
      <Failed busy={t >= GO} turn={t < GO ? 0 : (t - GO) * 0.4} a={spring(t - A)} b={spring(t - B)} c={spring(t - C)} up={gone ? 1 - ease(t - AWAY, 260) : 1} />
    </div>
  );
};
export const SNsmall = () => <div className="[&>div]:!w-full [&>div]:!h-[693px] [&>div>div:first-child]:!w-full">{SNsheet()}</div>;
