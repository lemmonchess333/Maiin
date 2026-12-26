/** Mockup only: reminders on hold (study 96). */
import type { ReactNode } from "react";
import { Bell, BellOff, CalendarDays, Check, ChevronLeft, ChevronRight, Medal, Trophy, Utensils, X } from "lucide-react";
import { LiftIcon, StreakIcon } from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import { Amber, R, Wide } from "./e";
import { Card, Disc, StatusBar, Switch } from "./kit";
import { ease, press, spring, TALL, useT } from "./motion";

const Times = ({ children }: { children: ReactNode }) => <span className="tabular-nums">{children}</span>;
/* A group; on hold its switches keep their place and go quiet. */
function Group({ title, held = 0, note = "On hold", children, foot }: { title: string; held?: number; note?: string; children: ReactNode; foot?: string }) {
  return (
    <>
      <div className="mb-2.5 mt-6 flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-[1.25rem] font-bold leading-tight">{title}</h2>
        {held > 0 && (
          <span className="text-[0.875rem] font-semibold text-warning-strong" style={{ opacity: held }}>
            {note}
          </span>
        )}
      </div>
      <Card className="px-3.5 py-0.5">{children}</Card>
      {foot && <p className="mt-2.5 px-1 text-[0.875rem] leading-snug text-muted-foreground">{foot}</p>}
    </>
  );
}
/* The way to its times stands in one column, just before the switch. */
const S = ({ on, held = 0, times }: { on?: boolean; held?: number; times?: boolean }) => (
  <span className="flex items-center gap-2.5">
    {times && <ChevronRight className="size-[18px] text-muted-foreground" />}
    <span style={{ opacity: 1 - 0.6 * held }}>
      <Switch on={on} />
    </span>
  </span>
);
function Hold({ a = 0, done = 0, bare }: { a?: number; done?: number; bare?: boolean }) {
  return (
    <Card className="relative overflow-hidden p-4">
      <Amber o={1 - done} />
      <div className="@container relative">
        <div className="flex items-center gap-3 @max-[9rem]:flex-wrap">
          <span className="relative shrink-0">
            <Disc tone="warn" I={bare ? Bell : BellOff} className="size-[48px] [&>svg]:size-[23px]" />
            {done > 0 && (
              <span className="absolute inset-0 rounded-full bg-background" style={{ opacity: Math.min(1, done * 2) }}>
                <Disc tone="ok" I={Check} className="size-[48px] [&>svg]:size-[25px]" />
              </span>
            )}
          </span>
          <div className="min-w-0 flex-1 @max-[9rem]:basis-full">
            <p className="text-[min(1.25rem,8.4vw)] font-bold leading-tight">{bare ? "Reminders are back on" : "Reminders on hold"}</p>
            <p className="mt-0.5 text-[0.9375rem] leading-snug text-muted-foreground">{bare ? "Next: dinner at 18:30" : "Your reminder times are saved."}</p>
          </div>
        </div>
        {!bare && (
          <>
            <p className="mt-3 text-pretty text-[0.9375rem] leading-snug">Notifications are off for Tropos on this iPhone.</p>
            <div className="mt-3.5 flex">
              <Wide loud down={a}>
                Open iPhone Settings
              </Wide>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
function Page({ held = 0, top, off, h = 852, scroll = 0, over }: { held?: number; top?: ReactNode; off?: boolean; h?: number; scroll?: number; over?: ReactNode }) {
  const q = { held };
  return (
    <div className="relative w-full overflow-hidden bg-background text-foreground" style={TALL || h < 800 ? { minHeight: h } : { height: h }}>
      <div className="px-4 pb-8 pt-[56px]" style={{ transform: `translateY(${-scroll}px)` }}>
        <span className="chip-edge flex size-[44px] items-center justify-center rounded-full bg-card">
          <ChevronLeft className="size-[22px]" />
        </span>
        <h1 className="mt-3 text-[min(1.9375rem,12.5vw)] font-bold leading-tight">Notifications</h1>
        {top && <div className="mt-4">{top}</div>}
        <Group title="Reminders" held={held}>
          <R I={Utensils} tone="food" name="Meals" sub={off ? "Breakfast, lunch and dinner" : <Times>08:00, 12:30, 18:30</Times>} right={<S times={!off} on={!off} {...q} />} />
          <R I={LiftIcon} tone="lift" name="Workouts" sub={off ? "On training days" : <Times>18:00 on training days</Times>} right={<S times={!off} on={!off} {...q} />} />
          <R I={StreakIcon} tone="lift" name="Streak" sub={off ? "If you haven’t logged today" : <Times>20:00 if you haven’t logged</Times>} right={<S times={!off} on={!off} {...q} />} />
          <R I={CalendarDays} tone="plain" name="Weekly review" sub="Monday at 09:00" right={<S on={!off} {...q} />} />
        </Group>
        <Group title="Badges and challenges" held={held}>
          <R I={Medal} tone="plain" name="Badge unlocked" sub="As you earn one" right={<S on={!off} {...q} />} />
          <R I={Trophy} tone="plain" name="Monthly challenges" sub="Near the start of each month" right={<S {...q} />} />
          <R I={Bell} tone="plain" name="Challenge reminders" sub="In the last three days of one you joined" right={<S {...q} />} />
        </Group>
        <Group title="Activity" held={held} note="Under the bell only" foot={held ? undefined : "These show under the bell on Social, and on your phone."}>
          {(
            [
              ["Props", true],
              ["Comments", true],
              ["New followers", false],
              ["Follow requests", true],
            ] as const
          ).map(([n, on]) => (
            <div key={n} className="flex min-h-[54px] flex-wrap items-center justify-between gap-x-3 py-2 [&+div]:border-t [&+div]:border-border">
              <p className="text-[1.0625rem] font-semibold">{n}</p>
              <Switch on={on} />
            </div>
          ))}
        </Group>
      </div>
      {scroll > 0 && <div className="absolute inset-x-0 top-0 h-[60px] bg-gradient-to-b from-background from-80% to-transparent" />}
      <StatusBar />
      {over && (
        <>
          <div className="absolute inset-0 z-30 bg-black/65" />
          <div className="absolute inset-x-0 bottom-0 z-40 rounded-t-[28px] bg-background px-4 pb-9 pt-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/.12)]">
            <span className="mx-auto mb-3 block h-[5px] w-10 rounded-full bg-muted-foreground/45" />
            {over}
          </div>
        </>
      )}
    </div>
  );
}
/* One tap on a reminder opens its times, in place of rows that unfold in the page. */
const MealTimes = () => (
  <>
    <div className="flex items-center justify-between">
      <h2 className="text-[1.4375rem] font-bold">Meals</h2>
      <span className="flex size-9 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <X className="size-[19px]" strokeWidth={2.4} />
      </span>
    </div>
    <Card className="mt-3 px-4 py-0.5">
      {(
        [
          ["Breakfast", "08:00", true],
          ["Lunch", "12:30", true],
          ["Dinner", "18:30", true],
        ] as const
      ).map(([n, t, on]) => (
        <div key={n} className="flex min-h-[62px] flex-wrap items-center justify-end gap-3 py-2 [&+div]:border-t [&+div]:border-border">
          <p className="min-w-max flex-1 text-[1.0625rem] font-semibold">{n}</p>
          <span className="chip-edge flex min-h-10 items-center rounded-full bg-muted px-4 text-[1.0625rem] font-semibold tabular-nums">{t}</span>
          <Switch on={on} />
        </div>
      ))}
    </Card>
  </>
);
export const SRhold = () => <Page held={1} top={<Hold />} />;
export const SRlow = () => <Page held={1} top={<Hold />} scroll={430} />;
export const SRon = () => <Page />;
export const SRoff = () => <Page off />;
export const SRtimes = () => <Page over={<MealTimes />} />;
export const SRsmall = () => <Page held={1} top={<Hold />} h={693} />;
/* The moving picture: allow it, come back, and everything wakes up. */
export const SRmove = () => {
  const t = useT();
  const left = 1150,
    back = 1900,
    fold = 4300;
  const away = t < left ? 0 : t < back ? ease(t - left, 220) : 1 - ease(t - back, 260);
  const woke = t < back ? 0 : ease(t - back - 250, 320);
  const k = t < fold ? 1 : Math.max(0, 1 - Math.min(1, spring(t - fold)));
  const h = t < back ? FULL : FULL - (FULL - 80) * Math.min(1, spring(t - back));
  return (
    <div className="relative h-[852px] overflow-hidden bg-background">
      <Page
        held={1 - woke}
        top={
          <div className="overflow-hidden rounded-[22px]" style={{ height: h * k, marginBottom: -16 * (1 - k), opacity: k }}>
            {t < back ? <Hold a={press(t, 900, 1050)} /> : <Hold bare done={ease(t - back - 250, 240)} />}
          </div>
        }
      />
      <span className={cn("absolute inset-0 z-50 flex items-center justify-center bg-black text-[1.0625rem] font-semibold text-white", away === 0 && "hidden")} style={{ opacity: away }}>
        iPhone Settings
      </span>
    </div>
  );
};
const FULL = 176;
