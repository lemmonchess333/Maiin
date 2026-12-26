/** Mockup only: Did that run count (study 85), ours and theirs together. */
import type { ReactNode } from "react";
import { ArrowRight, Check, ChevronLeft, Clock, Play, Share, SkipForward, X } from "lucide-react";
import { cn } from "@/lib/utils";
import dark from "./assets/route-dark.png";
import bright from "./assets/route-light.png";
import { Btn, Card, StatusBar } from "./kit";
import { ease, press, spring, useT } from "./motion";

const light = () => !document.documentElement.classList.contains("dark");
const Knob = ({ children, className }: { children: ReactNode; className: string }) => (
  <span className={cn("chip-edge absolute flex size-11 items-center justify-center rounded-full bg-card", className)}>{children}</span>
);
/* Our finish page: your own route, the distance, the week. */
export function Finish({ said, pop = 1 }: { said?: ReactNode; pop?: number }) {
  const bars = ["lift", "run", "lift", "run", "lift", "run", "rest"];
  return (
    <>
      <img src={light() ? bright : dark} alt="" className="absolute inset-x-0 top-0 w-full" />
      <div className="absolute inset-x-0 top-[300px] h-[52px] bg-gradient-to-t from-background to-transparent" />
      <Knob className="left-4 top-[56px]">
        <ChevronLeft className="size-[22px]" />
      </Knob>
      <Knob className="right-4 top-[290px]">
        <Play className="size-[18px] fill-running text-running" />
      </Knob>
      <span className="absolute left-4 top-[318px] flex size-[22px] items-center justify-center rounded-full bg-foreground text-[15px] font-bold leading-none text-background">i</span>
      <div className="absolute inset-x-4 top-[352px] flex items-center justify-between text-[14px]">
        <span>Route pace</span>
        <span className="flex items-center gap-1.5">
          Faster
          <span className="flex gap-[2px]">
            {[0, 1, 2].map((i) => (
              <span key={i} className={cn("h-[7px] w-[13px] rounded-full", i === 0 ? "bg-running-fill" : i === 1 ? "bg-running" : "bg-running/50")} />
            ))}
          </span>
          Slower
        </span>
      </div>
      <div className="absolute inset-x-4 top-[388px] text-center">
        <p className="text-[15px] text-muted-foreground">Sat 26 Dec · 08:05–09:25</p>
        <p className="mt-2 text-[20px] font-bold leading-none">Run done</p>
        <p className="mt-1 text-[68px] font-bold leading-none">13.50</p>
        <p className="mt-1 text-[17px] text-muted-foreground">km in 1:20:40</p>
        <div className="mt-6 flex justify-between [--l:hsl(var(--lifting))] [--r:hsl(var(--running))] dark:[--l:#9484f6] dark:[--r:#ef8197]">
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
            <span key={i} className="flex w-[46px] flex-col items-center gap-2 text-[16px] font-medium text-muted-foreground">
              <span className={cn("flex size-[27px] items-center justify-center", i === 5 && "rounded-full bg-foreground font-bold text-background")}>{d}</span>
              <span className={cn("h-[15px] w-full rounded-full", bars[i] === "lift" ? "bg-(--l)" : bars[i] === "run" ? "bg-(--r)" : "bg-muted-foreground/22")} />
            </span>
          ))}
        </div>
        <p className="mt-3 text-left text-[16px] text-muted-foreground">
          Lifts <b className="text-foreground">3</b> of 3<span className="ml-5">Runs </span>
          <b className="text-foreground">3</b>
        </p>
        {said && (
          <p className="chip-edge mx-auto mt-4 flex h-11 w-fit items-center gap-2 rounded-full bg-card px-4 text-[16px] font-semibold" style={{ transform: `scale(${0.8 + 0.2 * pop})`, opacity: Math.min(1, pop * 2) }}>
            {said}
          </p>
        )}
      </div>
      <div className="absolute inset-x-0 bottom-0 flex gap-2.5 bg-background px-4 pb-[26px] pt-3">
        <Btn kind="quiet" className="w-[130px]">
          <Share className="size-[18px]" /> Share
        </Btn>
        <Btn className="flex-1">Done</Btn>
      </div>
    </>
  );
}
/* The two sessions as shapes: six hard efforts, and one steady loop. */
const Efforts = () => (
  <svg width="98" height="56" viewBox="0 0 98 56" fill="currentColor" className="opacity-55">
    {Array.from({ length: 11 }, (_, i) => (
      <rect key={i} x={i * 9} y={i % 2 ? 38 : 8} width="7" height={i % 2 ? 14 : 44} rx="3" opacity={i % 2 ? 0.5 : 1} />
    ))}
  </svg>
);
const Loop = () => (
  <svg width="62" height="62" viewBox="0 0 330 330" fill="none" className="text-running-strong">
    <path d="M196 22c60 6 104 56 116 104 10 44 6 96-20 150-26 30-150 40-196 20C44 262 30 190 26 132 40 66 130 18 196 22Z" stroke="currentColor" strokeWidth="22" strokeLinejoin="round" />
    <circle cx="312" cy="150" r="25" fill="currentColor" stroke="hsl(var(--card))" strokeWidth="13" />
  </svg>
);
const WAYS = [
  [Check, "Yes, count it", "Today’s intervals are ticked off."],
  [SkipForward, "No, skip the intervals", "They come off today’s plan."],
  [Clock, "Decide later", "They stay on your plan."],
] as const;
function Ask({ up = 1, chosen = 0, down = 0 }: { up?: number; chosen?: number; down?: number }) {
  return (
    <>
      <div className="absolute inset-0 z-30 bg-black/55" style={{ opacity: Math.min(1, up) }} />
      <div className="absolute inset-x-0 bottom-0 z-40 rounded-t-[28px] bg-background px-4 pb-7 pt-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/.12)]" style={{ transform: `translateY(${(1 - up) * 105}%)` }}>
        {/* Below the edge, for the spring's small overshoot. */}
        <span className="absolute inset-x-0 top-full h-10 bg-background" />
        <span className="mx-auto mb-2.5 block h-[5px] w-10 rounded-full bg-muted-foreground/45" />
        <div className="flex items-start gap-3">
          <div className="flex-1 pt-1">
            <h1 className="text-[23px] font-bold leading-[1.15]">Count it as today’s intervals?</h1>
            <p className="mt-1 text-[15px] text-muted-foreground">Your run is saved either way</p>
          </div>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <X className="size-[19px]" strokeWidth={2.4} />
          </span>
        </div>
        <Card className="mt-3.5 flex items-center px-3 py-3.5 text-center">
          <div className="flex-1">
            <span className="flex h-[64px] items-center justify-center">
              <Efforts />
            </span>
            <p className="mt-1.5 text-[14px] text-muted-foreground">Planned</p>
            <p className="text-[16px] font-medium leading-tight text-muted-foreground">Intervals</p>
            <p className="mt-0.5 text-[14px] text-muted-foreground">6 × 400 m</p>
          </div>
          <ArrowRight className="mb-14 size-5 shrink-0 text-muted-foreground" />
          <div className="flex-1">
            <span className="flex h-[64px] items-center justify-center">
              <Loop />
            </span>
            <p className="mt-1.5 text-[14px] text-running-strong">You ran</p>
            <p className="text-[16px] font-bold leading-tight">Easy run</p>
            <p className="mt-0.5 text-[14px]">13.5 km · 5:59 /km</p>
          </div>
        </Card>
        <Card className="mt-3">
          {WAYS.map(([I, t, sub], i) => {
            const on = i === 0 ? chosen : 0;
            return (
              <div key={t} className="flex items-center gap-3 pl-3.5" style={{ opacity: i ? 1 - 0.6 * Math.min(1, chosen) : 1, transform: i ? undefined : `scale(${1 - down * 0.02})` }}>
                <span className="relative flex size-[42px] shrink-0 items-center justify-center rounded-full bg-muted">
                  <I className="size-[21px]" strokeWidth={2.2} />
                  {i === 0 && on > 0 && (
                    <span className="absolute inset-0 flex items-center justify-center rounded-full bg-success text-background" style={{ transform: `scale(${on})` }}>
                      <Check className="size-[23px]" strokeWidth={3} />
                    </span>
                  )}
                </span>
                <div className={cn("min-h-[62px] flex-1 py-2.5 pr-3.5", i < 2 && "border-b border-border")}>
                  <p className="text-[17px] font-semibold leading-snug">{t}</p>
                  <p className="text-[14px] leading-snug text-muted-foreground">{sub}</p>
                </div>
              </div>
            );
          })}
        </Card>
      </div>
    </>
  );
}
const Phone = ({ children, h = 852 }: { children: ReactNode; h?: number }) => (
  <div className="relative w-full overflow-hidden bg-background text-foreground" style={{ height: h }}>
    <StatusBar />
    {children}
  </div>
);
const TICKED = (
  <>
    <Check className="size-[18px] text-success-strong" strokeWidth={3} /> Intervals ticked off
  </>
);
export const SQask = () => (
  <Phone>
    <Finish />
    <Ask />
  </Phone>
);
export const SQdone = () => (
  <Phone>
    <Finish said={TICKED} />
  </Phone>
);
export const SQskip = () => (
  <Phone>
    <Finish said={<><SkipForward className="size-[17px]" /> Intervals skipped</>} />
  </Phone>
);
export const SQsmall = () => (
  <Phone h={693}>
    <Finish />
    <Ask />
  </Phone>
);
/* The moving picture: the sheet comes up, Yes, and the page says so. */
export const SQmove = () => {
  const t = useT();
  const UP = 700,
    YES = 2300,
    AWAY = 2750;
  const up = t < AWAY ? spring(t - UP) : 1 - ease(t - AWAY, 260);
  const pop = spring(t - AWAY - 200);
  return (
    <Phone>
      <Finish said={t > AWAY + 200 ? TICKED : undefined} pop={pop} />
      {up > 0 && <Ask up={up} down={press(t, YES - 90, YES)} chosen={spring(t - YES)} />}
    </Phone>
  );
};
