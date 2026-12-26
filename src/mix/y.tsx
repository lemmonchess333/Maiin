/** Mockup only: Your week (study 83), ours and theirs together. */
import type { ReactNode } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, X } from "lucide-react";
import { LiftIcon, RestIcon, RunIcon } from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import { Btn, Card, Seg, StatusBar } from "./kit";
import { Roll } from "./l";
import { ease, press, spring, useT } from "./motion";

type Kind = "rest" | "lift" | "run" | "both";
const WORD: Record<Kind, string> = { rest: "Rest", lift: "Lift", run: "Run", both: "Both" };
const KINDS: Kind[] = ["rest", "lift", "run", "both"];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const WAS: Kind[] = ["lift", "run", "rest", "lift", "run", "both", "rest"];
const at = (i: number, k: Kind) => WAS.map((x, j) => (j === i ? k : x));
const count = (w: Kind[], k: "lift" | "run") => w.filter((x) => x === k || x === "both").length;

const TINT: Record<Kind, string> = {
  lift: "hsl(var(--lifting) / .16)",
  run: "hsl(var(--running) / .16)",
  both: "linear-gradient(135deg, hsl(var(--lifting) / .2) 50%, hsl(var(--running) / .2) 50%)",
  rest: "hsl(var(--muted-foreground) / .15)",
};
const EDGE: Record<Kind, string> = { lift: "var(--lifting)", run: "var(--running)", both: "var(--lifting)", rest: "var(--muted-foreground)" };
function Mark({ k, s = 22 }: { k: Kind; s?: number }) {
  const st = { width: s, height: s };
  if (k === "both")
    return (
      <span className="flex items-center">
        <LiftIcon className="text-lifting-strong" style={{ width: s * 0.8, height: s * 0.8 }} />
        <RunIcon className="-ml-0.5 text-running-strong" style={{ width: s * 0.8, height: s * 0.8 }} />
      </span>
    );
  if (k === "lift") return <LiftIcon className="text-lifting-strong" style={st} />;
  if (k === "run") return <RunIcon className="text-running-strong" style={st} />;
  return <RestIcon className="text-muted-foreground" style={st} />;
}
function Day({ i, k, on, pop = 1, down = 0 }: { i: number; k: Kind; on: number; pop?: number; down?: number }) {
  return (
    <span
      className="flex h-[104px] flex-1 flex-col items-center justify-between rounded-[23px] py-3 text-[14px] font-semibold"
      style={{
        background: TINT[k],
        boxShadow: on ? `inset 0 0 0 ${2 * on}px hsl(${EDGE[k]} / ${on})` : undefined,
        transform: `scale(${1 - down * 0.05})`,
      }}
    >
      <span>{DAYS[i]}</span>
      <span className="flex h-6 items-center" style={{ transform: `scale(${pop})` }}>
        <Mark k={k} />
      </span>
      <span className={cn("text-[14px]", k === "rest" ? "text-muted-foreground" : k === "run" ? "text-running-strong" : "text-lifting-strong")}>{WORD[k]}</span>
    </span>
  );
}
/* Ours: the three counts. Theirs: what each was. One row for both. */
function Counts({ from, to, s = 1 }: { from: Kind[]; to: Kind[]; s?: number }) {
  const both = (w: Kind[]) => w.filter((x) => x === "both").length;
  const L: [string, number, number, string][] = [
    ["Lift days", count(from, "lift"), count(to, "lift"), "text-lifting-strong"],
    ["Run days", count(from, "run"), count(to, "run"), "text-running-strong"],
    ["Both", both(from), both(to), ""],
  ];
  return (
    <Card className="mt-4 flex py-3">
      {L.map(([n, a, z, tone], i) => (
        <div key={n} className={cn("flex-1 text-center", i > 0 && "border-l border-border")}>
          <p className={cn("flex h-[26px] items-center justify-center gap-1 text-[24px] font-bold leading-none", tone)}>
            {a !== z && (
              <span className="flex items-center gap-1 text-[18px] font-semibold text-muted-foreground" style={{ opacity: Math.min(1, s) }}>
                {a} <ArrowRight className="size-4" />
              </span>
            )}
            {s < 1 || s > 1 ? <Roll from={String(a)} to={String(z)} s={s} /> : z}
          </p>
          <p className="mt-1 text-[14px] text-muted-foreground">{n}</p>
        </div>
      ))}
    </Card>
  );
}
function Behind() {
  return (
    <div className="absolute inset-0 px-4 pt-[56px]">
      <p className="flex items-center gap-1 text-[24px] font-bold">
        <ChevronLeft className="-ml-1 size-6" /> Your plan
      </p>
      <Card className="mt-4 p-4">
        <p className="text-[17px] font-semibold">Lift days per week</p>
        <Seg options={["2", "3", "4", "5", "6"]} on={1} className="mt-2.5" />
        <p className="mt-4 text-[17px] font-semibold">Session length</p>
        <Seg options={["30", "45", "60", "75+"]} on={2} className="mt-2.5" />
        <p className="mt-4 flex items-center justify-between text-[17px] font-semibold">
          Weekly layout <ChevronRight className="size-5 text-muted-foreground" />
        </p>
      </Card>
    </div>
  );
}
function Sheet({ title, sub, back, reset, children, foot, h = 852 }: { title: string; sub: string; back?: boolean; reset?: number; children: ReactNode; foot: ReactNode; h?: number }) {
  return (
    <div className="relative w-full overflow-hidden bg-background text-foreground" style={{ height: h }}>
      <StatusBar />
      <Behind />
      <div className="absolute inset-0 z-30 bg-black/65" />
      <div className="absolute inset-x-0 bottom-0 z-40 rounded-t-[28px] bg-background px-4 pb-[26px] pt-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/.12)]">
        <span className="mx-auto mb-2.5 block h-[5px] w-10 rounded-full bg-muted-foreground/45" />
        <div className="flex items-start gap-2">
          {back && <ChevronLeft className="-ml-1 mt-1 size-[26px] shrink-0" />}
          <div className="flex-1 pt-1">
            <h1 className="text-[23px] font-bold leading-[1.15]">{title}</h1>
            <p className="mt-1 text-[15px] text-muted-foreground">{sub}</p>
          </div>
          {reset !== undefined && (
            <span className="flex h-9 items-center px-2 text-[16px] font-medium text-muted-foreground" style={{ opacity: reset }}>
              Reset
            </span>
          )}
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
type P = { week: Kind[]; day: number; act: string; note?: ReactNode; off?: boolean; h?: number; s?: number; tap?: (i: number) => number; lit?: (i: number) => number; pop?: number; show?: number };
function Edit({ week, day, act, note, off, h, s = 1, tap = () => 0, lit = (i) => (i === day ? 1 : 0), pop = 1, show = 1 }: P) {
  const changed = week.some((k, i) => k !== WAS[i]);
  return (
    <Sheet title="Your week" sub="Every week from now on" reset={changed ? Math.min(1, s) : 0} h={h} foot={<Btn className={off ? "opacity-40" : undefined}>{act}</Btn>}>
      <div className="mt-4 flex gap-[5px]">
        {week.map((k, i) => (
          <Day key={i} i={i} k={k} on={lit(i)} down={tap(i)} pop={i === day ? pop : 1} />
        ))}
      </div>
      <div className="mt-5 flex items-baseline justify-between">
        <h2 className="text-[20px] font-bold leading-tight">{LONG[day]}</h2>
        {week[day] !== WAS[day] && <span className="text-[15px] text-muted-foreground">Was {WORD[WAS[day]].toLowerCase()}</span>}
      </div>
      <Seg className="mt-2.5" options={KINDS.map((k) => WORD[k])} on={KINDS.indexOf(week[day])} />
      <Counts from={WAS} to={week} s={s} />
      {/* Always two lines tall, so the sheet never moves under a finger. */}
      <p className="mt-3 flex min-h-[42px] items-center px-1 text-[15px] leading-snug" style={{ opacity: Math.min(1, show) }}>
        <span>{note ?? (changed ? SAME : HINT)}</span>
      </p>
    </Sheet>
  );
}
const HINT = <span className="text-muted-foreground">Tap a day, then choose what goes on it.</span>;
const SAME = <span className="text-muted-foreground">Still three lift days, so your lift plan stays as it is.</span>;
const REBUILD = (
  <>
    <b className="font-semibold">Four lift days need a new lift plan.</b> <span className="text-muted-foreground">You’ll check it before it’s saved.</span>
  </>
);
export const SYlift = () => <Edit week={at(2, "lift")} day={2} act="Review change" note={REBUILD} />;
export const SYopen = () => <Edit week={WAS} day={5} act="Done" />;
export const SYrun = () => <Edit week={at(2, "run")} day={2} act="Save week" />;
export const SYseven = () => (
  <Edit
    week={["lift", "both", "lift", "lift", "both", "both", "lift"]}
    day={6}
    act="Review change"
    off
    note={<span className="font-semibold text-warning-strong">Plans hold up to six lift days. Make one a run or a rest.</span>}
  />
);
const Review = ({ to, rows }: { to: Kind[]; rows: readonly (readonly [string, string, string])[] }) => (
  <Sheet
    title="Your new week"
    sub="Every week from now on"
    back
    foot={
      <>
        <Btn>Save and rebuild lifts</Btn>
        <Btn kind="text" className="mt-1 -mb-2">
          Keep current week
        </Btn>
      </>
    }
  >
    <div className="mt-4 flex gap-[5px]">
      {to.map((k, i) => (
        <Day key={i} i={i} k={k} on={k === WAS[i] ? 0 : 1} />
      ))}
    </div>
    <Card className="mt-4 px-4">
      {rows.map(([n, a, z], i) => (
        <div key={n} className={cn("flex min-h-[50px] flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-2.5 text-[16px]", i > 0 && "border-t border-border")}>
          <span className="whitespace-nowrap text-muted-foreground">{n}</span>
          <span className="ml-auto flex items-center gap-1.5 text-right font-semibold">
            <span className="shrink-0 font-medium text-muted-foreground">{a}</span>
            <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
            {z}
          </span>
        </div>
      ))}
    </Card>
    <p className="px-1 pt-3 text-[15px] leading-snug">
      <b className="font-semibold">Rebuilding can’t be undone.</b>{" "}
      <span className="text-muted-foreground">Workouts you’ve done stay in your history. Coming runs may move to fit.</span>
    </p>
  </Sheet>
);
/* The moving picture: a tap on Wednesday, then on Lift. */
export const SYmove = () => {
  const t = useT();
  const A = 800,
    B = 1700;
  const s = spring(t - B);
  const on = ease(t - A, 180);
  return (
    <Edit
      week={t >= B ? at(2, "lift") : WAS}
      day={t >= A ? 2 : 5}
      act={t >= B ? "Review change" : "Done"}
      note={t >= B ? REBUILD : undefined}
      s={t >= B ? s : 1}
      show={t >= B ? ease(t - B, 220) : 1}
      lit={(i) => (i === 2 ? on : i === 5 ? 1 - on : 0)}
      tap={(i) => (i === 2 ? press(t, A - 90, A) : 0)}
      pop={t >= B ? 0.6 + 0.4 * s : 1}
    />
  );
};
export const SYsmall = () => <Edit week={at(2, "lift")} day={2} act="Review change" note={REBUILD} h={693} />;
export const SYreview = () => (
  <Review
    to={at(2, "lift")}
    rows={[
      ["Wednesday", "Rest", "Lift"],
      ["Lift days", "3", "4"],
      ["Lift plan", "Full Body", "Upper / Lower"],
    ]}
  />
);
export const SYfive = () => (
  <Review
    to={at(2, "lift").map((k, i) => (i === 6 ? "lift" : k))}
    rows={[
      ["Wednesday", "Rest", "Lift"],
      ["Sunday", "Rest", "Lift"],
      ["Lift days", "3", "5"],
      ["Lift plan", "Full Body", "Push / Pull / Legs + Upper / Lower"],
    ]}
  />
);
