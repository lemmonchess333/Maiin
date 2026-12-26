/** Mockup only: Your week (study 83), ours and theirs together. */
import type { ReactNode } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, X } from "lucide-react";
import { LiftIcon, RestIcon, RunIcon } from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import { Btn, Card, Seg, StatusBar } from "./kit";
import { Roll } from "./l";
import { spring, useT } from "./motion";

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
/* `from` is what the day was a moment ago; `s` how far it has crossed over. */
function Day({ i, k, from, s = 1, size = 1 }: { i: number; k: Kind; from?: Kind; s?: number; size?: number }) {
  const over = from && from !== k ? Math.min(1, Math.max(0, s)) : 1;
  const face = (x: Kind, show: number, grow: number) => (
    <>
      <span className="absolute inset-0 rounded-[23px]" style={{ background: TINT[x], opacity: show }} />
      <span className="absolute inset-x-0 top-[40px] flex h-6 items-center justify-center" style={{ opacity: show, transform: `scale(${grow})` }}>
        <Mark k={x} />
      </span>
      <span
        className={cn("absolute inset-x-0 bottom-3 text-center leading-none", x === "rest" ? "text-muted-foreground" : x === "run" ? "text-running-strong" : "text-lifting-strong")}
        style={{ opacity: show }}
      >
        {WORD[x]}
      </span>
    </>
  );
  return (
    <span className="relative h-[104px] flex-1 text-[14px] font-semibold" style={{ transform: `scale(${size})` }}>
      {over < 1 && face(from!, 1 - over, 1 - 0.3 * over)}
      {face(k, over, over < 1 ? 0.6 + 0.4 * s : 1)}
      <span className="absolute inset-x-0 top-3 text-center leading-none">{DAYS[i]}</span>
    </span>
  );
}
/* The chosen day's outline: the text colour, so it never reads as lifting. */
function Outline({ x }: { x: number }) {
  return (
    <span
      className="pointer-events-none absolute inset-y-0 left-0 z-10 rounded-[23px] border-2 border-foreground"
      style={{ width: "calc((100% - 30px) / 7)", transform: `translateX(calc(${x} * (100% + 5px)))` }}
    />
  );
}
/* Ours: the three counts. Theirs: what each was. The third is the days
   with anything on them: a day with both is one of them, not two. */
function Counts({ from, to, s = 1 }: { from: Kind[]; to: Kind[]; s?: number }) {
  const active = (w: Kind[]) => w.filter((x) => x !== "rest").length;
  const L: [string, number, number, string][] = [
    ["Lifts", count(from, "lift"), count(to, "lift"), "text-lifting-strong"],
    ["Runs", count(from, "run"), count(to, "run"), "text-running-strong"],
    ["Active days", active(from), active(to), ""],
  ];
  return (
    <Card className="mt-4 flex py-3">
      {L.map(([n, a, z, tone], i) => (
        <div key={n} className={cn("flex-1 text-center", i > 0 && "border-l border-border")}>
          <p className={cn("flex h-[26px] items-center justify-center gap-1 text-[24px] font-bold leading-none", tone)}>
            {a !== z && (
              <span className="flex items-center gap-1 overflow-hidden text-[18px] font-semibold text-muted-foreground" style={{ opacity: Math.min(1, s), width: 31 * Math.max(0, Math.min(1, s)), marginRight: -4 * (1 - Math.min(1, s)) }}>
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
type P = { week: Kind[]; day: number; act: string; note?: ReactNode; off?: boolean; h?: number; s?: number; from?: Kind[]; x?: number; size?: (i: number) => number; back?: boolean };
function Edit({ week, day, act, note, off, h, s = 1, from, x = day, size = () => 1, back }: P) {
  const now = back ? WAS[day] : week[day];
  const changed = week.some((k, i) => k !== WAS[i]);
  return (
    <Sheet title="Your week" sub="Repeats every week" reset={changed ? Math.min(1, s) : 0} h={h} foot={<Btn className={off ? "opacity-40" : undefined}>{act}</Btn>}>
      <div className="relative mt-4 flex gap-[5px]">
        {week.map((k, i) => (
          <Day key={i} i={i} k={k} from={from?.[i]} s={s} size={size(i)} />
        ))}
        <Outline x={x} />
      </div>
      <div className="mt-5 flex items-baseline justify-between">
        <h2 className="text-[20px] font-bold leading-tight">{LONG[day]}</h2>
        {now !== WAS[day] && <span className="text-[15px] text-muted-foreground">Was {WORD[WAS[day]].toLowerCase()}</span>}
      </div>
      <Seg className="mt-2.5" options={KINDS.map((k) => WORD[k])} on={KINDS.indexOf(now)} />
      <Counts from={WAS} to={week} s={s} />
      {/* The sheet opens up for it, on the same spring. */}
      {note && (
        <div className="overflow-hidden" style={{ height: 54 * s, opacity: Math.min(1, Math.max(0, s)) }}>
          <p className="px-1 pt-3 text-[15px] leading-snug">{note}</p>
        </div>
      )}
    </Sheet>
  );
}
const REBUILD = (
  <>
    <b className="font-semibold">Four lift days need a new lift plan.</b> <span className="text-muted-foreground">You’ll check it before it’s saved.</span>
  </>
);
export const SYlift = () => <Edit week={at(2, "lift")} day={2} act="Review changes" note={REBUILD} />;
export const SYopen = () => <Edit week={WAS} day={5} act="Done" />;
export const SYrun = () => <Edit week={at(2, "run")} day={2} act="Save changes" />;
export const SYseven = () => (
  <Edit
    week={["lift", "both", "lift", "lift", "both", "both", "lift"]}
    day={6}
    act="Review changes"
    off
    note={<span className="font-semibold text-warning-strong">Plans hold up to six lift days. Make one a run or a rest.</span>}
  />
);
const Review = ({ to, rows }: { to: Kind[]; rows: readonly (readonly [string, string, string])[] }) => (
  <Sheet
    title="Your new week"
    sub="Repeats every week"
    back
    foot={
      <>
        <Btn>Save and rebuild</Btn>
        <Btn kind="text" className="mt-1 -mb-2">
          Keep current week
        </Btn>
      </>
    }
  >
    <div className="relative mt-4 flex gap-[5px]">
      {to.map((k, i) => (
        <Day key={i} i={i} k={k} />
      ))}
      {to.map((k, i) => k !== WAS[i] && <Outline key={i} x={i} />)}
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
/* The moving picture: Wednesday, then Lift, then Rest again. */
export const SYmove = () => {
  const t = useT();
  const A = 800,
    B = 1700,
    C = 3100;
  /* Up to 1.03 and back, over about 220 ms. */
  const bump = (from: number) => 1 + 0.03 * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - from) / 220)));
  const size = (i: number) => (i === 2 ? bump(A) * bump(B) * bump(C) : 1);
  const x = 5 - 3 * spring(t - A);
  if (t < B) return <Edit week={WAS} day={t >= A ? 2 : 5} x={x} size={size} act="Done" />;
  const back = t >= C;
  return <Edit week={at(2, "lift")} from={WAS} day={2} x={x} size={size} s={back ? 1 - spring(t - C) : spring(t - B)} act={back ? "Done" : "Review changes"} note={REBUILD} back={back} />;
};
export const SYsmall = () => <Edit week={at(2, "lift")} day={2} act="Review changes" note={REBUILD} h={693} />;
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
