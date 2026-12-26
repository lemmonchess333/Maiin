/** Mockup only: Which swaps stay (study 82), to the owner's direction of
    26 December: the sheet, separate before and after, a soft lilac choice. */
import type { ReactNode } from "react";
import { ArrowRight, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Btn, Card, Move, StatusBar } from "./kit";
import { ease, press, spring, useT } from "./motion";

/* The review stays behind, with the session on it. */
function Behind() {
  return (
    <div className="absolute inset-0 px-4 pt-[56px] text-center">
      <p className="text-[16px] text-muted-foreground">Push A · Sat 26 Dec · 18:02–18:54</p>
      <Move id="incline-db-press" className="mx-auto mt-2 h-[130px] w-[150px]" />
      <p className="mt-2 text-[22px] font-bold">Review workout</p>
      <p className="text-[38px] font-bold leading-none">5,420</p>
      <p className="mt-1 text-[18px] text-muted-foreground">kg lifted in 52 min</p>
    </div>
  );
}
function Sheet({ title, children, foot, h = 852 }: { title: string; children: ReactNode; foot: ReactNode; h?: number }) {
  return (
    <div className="relative w-full overflow-hidden bg-background text-foreground" style={{ height: h }}>
      <StatusBar />
      <Behind />
      <div className="absolute inset-0 z-30 bg-black/65" />
      <div className="absolute inset-x-0 bottom-0 z-40 rounded-t-[28px] bg-background px-4 pb-5 pt-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/.12)]">
        <span className="mx-auto mb-2.5 block h-[5px] w-10 rounded-full bg-muted-foreground/45" />
        <div className="flex items-start gap-3">
          <div className="flex-1 pt-1">
            <h1 className="text-[23px] font-bold leading-[1.15]">{title}</h1>
            <p className="mt-1 text-[15px] text-muted-foreground">From your next session</p>
          </div>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <X className="size-[19px]" strokeWidth={2.4} />
          </span>
        </div>
        {children}
        <div className="mt-4">{foot}</div>
      </div>
    </div>
  );
}
type Swap = { a: string; b: string; was: string; now: string; start: string };
const TWO: Swap[] = [
  { a: "bench-press", b: "incline-db-press", was: "Bench Press", now: "Incline Dumbbell Press", start: "28 kg × 8" },
  { a: "overhead-press", b: "arnold-press", was: "Overhead Press", now: "Arnold Press", start: "16 kg × 10" },
];
/* `on` lights the card; `pop` is the check's spring; `down` is the finger. */
function Pick({ s, on, pop = on, down = 0, ask }: { s: Swap; on: number; pop?: number; down?: number; ask?: boolean }) {
  const lit = on > 0.5;
  return (
    <Card
      className="relative flex p-3 pb-3.5"
      style={{
        transform: `scale(${1 - down * 0.015})`,
        ...(on > 0 && {
          background: `linear-gradient(hsl(var(--lifting) / ${0.1 * on}), hsl(var(--lifting) / ${0.1 * on})), hsl(var(--card))`,
          boxShadow: `inset 0 0 0 1.5px hsl(var(--lifting) / ${0.9 * on})`,
        }),
      }}
    >
      <div className="flex w-[112px] flex-col items-center text-center">
        <span className="flex h-[84px] items-end">
          <Move id={s.a} className="h-[70px] w-[92px] opacity-60 dark:opacity-40" />
        </span>
        <p className="mt-2 text-[15px] leading-tight text-muted-foreground">{s.was}</p>
      </div>
      <ArrowRight className="mt-[42px] size-5 shrink-0 text-muted-foreground" />
      <div className="flex min-w-0 flex-1 flex-col items-center text-center">
        <Move id={s.b} className="h-[84px] w-[118px]" />
        <p className="mt-2 text-[16px] font-bold leading-tight">{s.now}</p>
        <p className={cn("mt-0.5 text-[15px] font-medium leading-tight", lit ? "text-lifting-strong" : "text-muted-foreground")}>
          {lit || ask ? `Starts at ${s.start}` : "Today only"}
        </p>
      </div>
      {!ask && (
        <span className="absolute right-3 top-3 flex size-[26px] items-center justify-center rounded-full border-2" style={{ borderColor: `hsl(var(--muted-foreground) / ${0.6 * (1 - on)})` }}>
          <span className="absolute -inset-[2px] flex items-center justify-center rounded-full bg-lifting text-white dark:text-[#131318]" style={{ transform: `scale(${pop})`, opacity: Math.min(1, on * 2) }}>
            <svg width="15" height="15" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="m3 7.5 2.6 2.6L11 4.5" />
            </svg>
          </span>
        </span>
      )}
    </Card>
  );
}
const LABEL = ["Keep original plan", "Keep 1 swap", "Keep both swaps"];
function Two({ n, cards, today = n ? 1 : 0 }: { n: number; cards: ReactNode; today?: number }) {
  return (
    <Sheet
      title="Which swaps stay in Push A?"
      foot={
        <>
          <Btn>{LABEL[n]}</Btn>
          {/* Its room is kept, so the sheet never jumps under a finger. */}
          <div style={{ opacity: today }}>
            <Btn kind="text" className="mt-1">
              Just for today
            </Btn>
          </div>
        </>
      }
    >
      <div className="mt-3.5 space-y-2.5">{cards}</div>
    </Sheet>
  );
}
const still = (a: number, b: number) => (
  <Two
    n={a + b}
    cards={
      <>
        <Pick s={TWO[0]} on={a} />
        <Pick s={TWO[1]} on={b} />
      </>
    }
  />
);
export const SWone = () => still(1, 0);
export const SWboth = () => still(1, 1);
export const SWnone = () => still(0, 0);
export const SWsingle = () => (
  <Sheet
    title="Keep Arnold Press in Push A?"
    foot={
      <>
        <Btn>Keep it in my plan</Btn>
        <Btn kind="text" className="mt-1">
          Just for today
        </Btn>
      </>
    }
  >
    <div className="mt-3.5">
      <Pick s={TWO[1]} on={0} ask />
    </div>
  </Sheet>
);
/* The moving picture: one tap on each card. */
export const SWmove = () => {
  const t = useT();
  const card = (s: Swap, tap: number) => (
    <Pick s={s} on={ease(t - tap, 180)} pop={spring(t - tap)} down={press(t, tap - 90, tap)} />
  );
  return (
    <Two
      n={(t >= 800 ? 1 : 0) + (t >= 2000 ? 1 : 0)}
      today={ease(t - 800, 180)}
      cards={
        <>
          {card(TWO[0], 800)}
          {card(TWO[1], 2000)}
        </>
      }
    />
  );
};
export const SWsmall = () => (
  <div className="[&>div]:!h-[693px]">{still(1, 0)}</div>
);
