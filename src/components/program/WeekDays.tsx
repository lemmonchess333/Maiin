import { useEffect, useRef } from "react";
import { AnimatePresence, m } from "framer-motion";
import { LiftIcon, RestIcon, RunIcon } from "@/components/icons/TroposIcons";
import { useMotionSafe } from "@/hooks/useMotionSafe";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { DURATION_FAST, EASE_OUT, EASE_OUT_CSS } from "@/lib/motion";
import {
  DAY_LABELS,
  DAY_NAMES,
  SCHEDULE_TYPE_LABEL,
  type DayType,
  type ScheduleDay,
} from "@/lib/scheduleUtils";
import { cn } from "@/lib/utils";

/** The gap between two days, px: the outline's steps are measured in it. */
const GAP = 5;

/* The two sports' washes and their words' readable step. A day with both is
   half of each; its word takes lifting's step, as Both's purple is
   lifting's. */
const FILL: Record<DayType, string> = {
  rest: "bg-muted",
  lift: "bg-lifting/15",
  run: "bg-running/15",
  both: "bg-[linear-gradient(135deg,hsl(var(--lifting)/0.2)_50%,hsl(var(--running)/0.2)_50%)]",
};
/** A lift's word and mark, and a day with both's. */
const LIFT_INK = "text-lifting-strong";
const INK: Record<DayType, string> = {
  rest: "text-muted-foreground",
  lift: LIFT_INK,
  run: "text-running-strong",
  both: LIFT_INK,
};

/** The day's icon, in its word's colour. */
function Mark({ type }: { type: DayType }) {
  if (type === "both")
    return (
      <span className="flex items-center">
        <LiftIcon className="size-[18px]" />
        <RunIcon className={cn("-ml-[2px] size-[18px]", INK.run)} />
      </span>
    );
  const Icon = type === "lift" ? LiftIcon : type === "run" ? RunIcon : RestIcon;
  return <Icon className="size-[22px]" />;
}

/** What a day is, over the whole pill. A change crosses from one to the
 *  other: the old one goes as the new one comes, its icon growing in. */
function Face({ type }: { type: DayType }) {
  const motionSafe = useMotionSafe();
  const cross = { duration: DURATION_FAST, ease: EASE_OUT };
  return (
    <AnimatePresence initial={false}>
      <m.span
        key={type}
        aria-hidden="true"
        className={cn(
          "absolute inset-0 flex flex-col items-center justify-end rounded-full pb-[12px] @max-[15em]:pb-[22px]",
          FILL[type],
          INK[type]
        )}
        initial={motionSafe({ opacity: 0 })}
        animate={{ opacity: 1 }}
        exit={motionSafe({ opacity: 0 })}
        transition={cross}
      >
        <m.span
          className="mb-[13px] flex h-[24px] items-center @max-[15em]:mb-0"
          initial={motionSafe({ scale: 0.6 })}
          animate={{ scale: 1 }}
          transition={cross}
        >
          <Mark type={type} />
        </m.span>
        <span className="text-sm leading-none @max-[15em]:hidden">
          {SCHEDULE_TYPE_LABEL[type]}
        </span>
      </m.span>
    </AnimatePresence>
  );
}

function DayName({ day }: { day: number }) {
  const name = DAY_LABELS[day];
  return (
    <span
      aria-hidden="true"
      className="absolute inset-x-0 top-[12px] text-center text-sm leading-none"
    >
      {name[0]}
      <span className="@max-[15em]:hidden">{name.slice(1)}</span>
    </span>
  );
}

const PILL =
  "relative h-[104px] min-w-0 flex-1 rounded-full font-semibold text-foreground";
const OUTLINE = "rounded-full border-2 border-foreground";

/** One day to choose. It swells and settles as it is chosen and as it
 *  changes, so the tap is answered where the finger is. */
function DayButton({
  day,
  chosen,
  disabled,
  onChoose,
}: {
  day: ScheduleDay;
  chosen: boolean;
  disabled: boolean;
  onChoose: () => void;
}) {
  const reduced = useReducedMotion();
  const button = useRef<HTMLButtonElement>(null);
  const now = `${chosen} ${day.type}`;
  const last = useRef(now);
  useEffect(() => {
    const same = last.current === now;
    last.current = now;
    if (same || !chosen || reduced) return;
    button.current?.animate?.(
      [
        { transform: "none" },
        { transform: "scale(1.03)" },
        { transform: "none" },
      ],
      { duration: 220, easing: EASE_OUT_CSS }
    );
  }, [now, chosen, reduced]);
  return (
    <button
      ref={button}
      type="button"
      aria-pressed={chosen}
      aria-label={`${DAY_NAMES[day.day]}: ${SCHEDULE_TYPE_LABEL[day.type]}`}
      disabled={disabled}
      onClick={onChoose}
      className={cn(
        PILL,
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      )}
    >
      <Face type={day.type} />
      <DayName day={day.day} />
    </button>
  );
}

/**
 * A week as seven tall days, Monday first: each one's wash, icon and word
 * say what it is (Your week; owner, 26 December 2026, DESIGN_DECISIONS
 * §14bg). `week` is in the order drawn.
 *
 * With `onChoose` each is a button, and a plain outline in the text's
 * colour glides to the chosen one; the sport colours never mark a choice.
 * Without it the week is only read, and `outlined` days keep the outline:
 * the ones a change would touch.
 *
 * In the largest text a pill has room for the day's letter and the icon
 * only. Its button still says both words, and the chosen day is named in
 * full under the week.
 */
export default function WeekDays({
  week,
  chosen,
  onChoose,
  outlined = [],
  disabled = false,
}: {
  week: readonly ScheduleDay[];
  chosen?: number;
  onChoose?: (day: number) => void;
  outlined?: readonly number[];
  disabled?: boolean;
}) {
  const at = week.findIndex((d) => d.day === chosen);
  if (!onChoose)
    return (
      <ol
        aria-label="Your new week"
        className="m-0 flex list-none gap-[5px] p-0"
      >
        {week.map((d) => (
          <li key={d.day} className={PILL}>
            <span className="sr-only">
              {`${DAY_NAMES[d.day]}: ${SCHEDULE_TYPE_LABEL[d.type]}`}
            </span>
            <Face type={d.type} />
            <DayName day={d.day} />
            {outlined.includes(d.day) && (
              <span
                aria-hidden="true"
                data-testid="outlined-day"
                className={cn("absolute inset-0", OUTLINE)}
              />
            )}
          </li>
        ))}
      </ol>
    );
  return (
    <div
      role="group"
      aria-label="Days of the week"
      className="relative flex gap-[5px]"
    >
      {week.map((d) => (
        <DayButton
          key={d.day}
          day={d}
          chosen={d.day === chosen}
          disabled={disabled}
          onChoose={() => onChoose(d.day)}
        />
      ))}
      {at >= 0 && (
        <span
          aria-hidden="true"
          data-testid="chosen-day"
          className={cn(
            "pointer-events-none absolute inset-y-0 left-0 motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out",
            OUTLINE
          )}
          style={{
            width: `calc((100% - ${GAP * 6}px) / 7)`,
            transform: `translateX(calc(${at} * (100% + ${GAP}px)))`,
          }}
        />
      )}
    </div>
  );
}
