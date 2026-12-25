import type { ReactNode } from "react";
import { PRICES } from "@/website/copy";
import { TRIAL_WEEK } from "@/website/data/pro";
import type { DayKey } from "@/website/data/types";
import { DAY_NAME, DAY_SHORT } from "@/website/parts/weekDays";
import { TOLD_WEEK } from "@/website/pro/planShapes";

interface Mark {
  what: string;
  more?: ReactNode;
}

const { starts, email, cancelBy, paysFrom } = TRIAL_WEEK;
/** What happens on a day of the free week. The days are the reminder's own
 *  sums (`functions/lib/trialReminder.js`), printed. */
const MARKS: Partial<Record<DayKey, Mark>> = {
  [starts.day]: { what: "All of Pro opens", more: "Nothing to pay today" },
  [email.day]: {
    what: "An email from us",
    more: `At ${email.time}: two days left to cancel`,
  },
  [cancelBy.day]: {
    what: "Last day to cancel",
    more: "Up to the time you started",
  },
};

/** The free days as a calendar week, and the Monday the money starts. */
export default function FreeWeek() {
  return (
    <section
      id="free-week"
      className="site-white site-section"
      aria-labelledby="free-week-title"
    >
      <div className="site-container">
        <h2 id="free-week-title" className="site-h2">
          We email you before the free week ends
        </h2>
        <p className="site-lede mt-4 max-w-[34em] text-muted-foreground md:mt-6">
          Start on a {starts.name} and it looks like this, around a week of
          training. Any other day works the same way.
        </p>
        <ol className="pro-week">
          {TOLD_WEEK.map((day) => {
            const mark = MARKS[day.key];
            return (
              <li key={day.key} data-marked={mark ? "" : undefined}>
                <Day name={DAY_NAME[day.key]} short={DAY_SHORT[day.key]}>
                  <span className="pro-week-session">
                    <i data-kind={day.kind} aria-hidden="true" />
                    {day.short}
                  </span>
                </Day>
                {mark && <Words {...mark} />}
              </li>
            );
          })}
          <li data-pays="">
            <Day
              name={`${DAY_NAME[paysFrom.day]}, a week later`}
              short={`Next ${DAY_SHORT[paysFrom.day]}`}
            />
            <Words
              what={`${PRICES.yearly} a year begins`}
              more={`Or ${PRICES.monthly} a month`}
            />
          </li>
        </ol>
        <p className="mt-6 max-w-[42em] text-muted-foreground md:mt-8">
          Cancel in your iPhone’s Settings, under your name, then Subscriptions.
          Pro stays on until the {TRIAL_WEEK.days} days end, and everything
          you’ve logged stays.
        </p>
      </div>
    </section>
  );
}

function Day({
  name,
  short,
  children,
}: {
  name: string;
  short: string;
  children?: ReactNode;
}) {
  return (
    <div className="pro-week-day">
      <span className="sr-only">{name}</span>
      <span aria-hidden="true">{short}</span>
      {children}
    </div>
  );
}

function Words({ what, more }: Mark) {
  return (
    <p className="pro-week-words">
      <b>{what}</b> {more && <span>{more}</span>}
    </p>
  );
}
