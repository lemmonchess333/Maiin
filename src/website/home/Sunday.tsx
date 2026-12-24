import { useRef, type CSSProperties } from "react";
import { formatDuration } from "@/utils/formatters";
import { REVIEW, WEEK6, WEEK7 } from "@/website/home/facts";
import DayChapter, { DayName } from "@/website/home/DayChapter";
import { usePlayOnce } from "@/website/parts/usePlayOnce";
import { DAY_NAME, DAY_SHORT } from "@/website/parts/weekDays";

const minutesOf = (day: (typeof WEEK6.days)[number]) =>
  day.sessions.reduce((sum, session) => sum + session.minutes, 0);
const LONGEST = Math.max(...WEEK6.days.map(minutesOf));

/** The app's weekly review of the week just told. */
function Review() {
  const card = useRef<HTMLDivElement>(null);
  const { phase } = usePlayOnce(card, { duration: 900 });
  const kilometres = `${String(REVIEW.km)} km in `;
  return (
    <div ref={card} className="site-card review">
      <h4 className="text-base text-muted-foreground">
        Week {WEEK6.week}, the review
      </h4>
      <p className="mt-2 flex items-baseline gap-3">
        <b className="site-figure">
          {REVIEW.done} of {REVIEW.planned}
        </b>{" "}
        <span className="text-xl font-semibold">sessions</span>
      </p>
      <ul
        className="review-bars"
        data-empty={phase === "ready" ? "" : undefined}
      >
        {WEEK6.days.map((day, i) => {
          const minutes = minutesOf(day);
          return (
            <li
              key={day.key}
              data-kind={day.sessions[0].kind}
              style={
                {
                  "--long": (minutes / LONGEST).toFixed(3),
                  "--at": i,
                } as CSSProperties
              }
            >
              <i aria-hidden="true" />
              <span aria-hidden="true">{DAY_SHORT[day.key]}</span>
              <span className="sr-only">
                {DAY_NAME[day.key]},{" "}
                {minutes > 0 ? `${String(minutes)} min done` : "rest"}
              </span>
            </li>
          );
        })}
      </ul>
      <dl className="review-sums">
        <div>
          <dt data-sport="lift">Lifting</dt>
          <dd>{formatDuration(REVIEW.liftMinutes * 60)}</dd>
        </div>
        <div>
          <dt data-sport="run">Running</dt>
          <dd>
            {kilometres}
            {formatDuration(REVIEW.runMinutes * 60)}
          </dd>
        </div>
      </dl>
    </div>
  );
}

/** Sunday: the week added up, and the next one ready. */
export default function Sunday() {
  return (
    <DayChapter day="sun" word="Sunday">
      <div className="site-container">
        <DayName word="Sunday" tone="ink">
          <b>Weekly review, then rest</b>
        </DayName>
        <div className="mt-8 md:mt-12">
          <h3 className="site-h3">The week, added up</h3>
          <p className="site-lede mt-3 text-muted-foreground">
            The next one starts from what you did in this one.
          </p>
        </div>
        <div className="mt-8 grid items-stretch gap-4 md:gap-6 lg:grid-cols-2">
          <Review />
          <div className="site-card next-week">
            <h4 className="text-xl font-bold">Next week is ready</h4>
            <ul>
              {WEEK7.days.map((day) => (
                <li key={day.key} data-kind={day.sessions[0].kind}>
                  <span className="text-muted-foreground" aria-hidden="true">
                    {DAY_SHORT[day.key]}
                  </span>
                  <span className="sr-only">{DAY_NAME[day.key]}</span>
                  <b>{day.sessions[0].name}</b>
                  <span className="text-muted-foreground">
                    {day.sessions[0].minutes > 0 &&
                      `${String(day.sessions[0].minutes)} min`}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <p className="site-small mt-4 text-muted-foreground">
          The example week, and the one after it.
        </p>
      </div>
    </DayChapter>
  );
}
