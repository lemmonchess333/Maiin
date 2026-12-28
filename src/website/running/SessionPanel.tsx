import { parseLocalDate } from "@/lib/dateHelpers";
import {
  formatClock,
  formatDuration,
  formatWeekdayDayMonth,
} from "@/utils/formatters";
import type { SitePlan, SiteSession } from "@/website/data/types";
import SportPhoto from "@/website/parts/SportPhoto";
import type { PlanPlace } from "@/website/parts/PlanGrid";
import type { SitePhotoName } from "@/website/photos";
import { aboutSession } from "@/website/running/sessionWords";

const PHOTOS: Record<
  "easy" | "hard" | "long" | "race" | "A" | "B",
  { name: SitePhotoName; focus: string }
> = {
  easy: { name: "home-run-street-crew", focus: "30% 45%" },
  hard: { name: "home-run-tempo", focus: "50% 22%" },
  long: { name: "home-run-long-forest", focus: "50% 20%" },
  race: { name: "home-run-race-day", focus: "50% 24%" },
  A: { name: "home-legs-back-squat", focus: "50% 24%" },
  B: { name: "home-push-dumbbell-press", focus: "46% 42%" },
};

function photoOf(session: SiteSession) {
  if (session.kind === "lift")
    return PHOTOS[session.name.endsWith("B") ? "B" : "A"];
  return PHOTOS[session.kind === "rest" ? "easy" : session.kind];
}

/** What the plan says about one session: its time, its distance and its
 *  pace, or its lifts. */
export function SessionFacts({
  session,
  className = "",
}: {
  session: SiteSession;
  className?: string;
}) {
  if (session.exercises)
    return (
      <ul className={`session-lifts ${className}`}>
        {session.exercises.map((lift) => (
          <li key={lift.id}>
            <span>{lift.name}</span>
            <span>
              {lift.sets} × {lift.reps}
              {lift.seconds && " s"}
            </span>
            <span>{lift.kg > 0 && `${String(lift.kg)} kg`}</span>
          </li>
        ))}
      </ul>
    );
  const race = session.kind === "race";
  return (
    <dl className={`session-facts ${className}`}>
      {race ? (
        <div>
          <dt>Predicted</dt>
          <dd>{session.line}</dd>
        </div>
      ) : (
        <div>
          <dt>Time</dt>
          <dd>{formatDuration(session.minutes * 60)}</dd>
        </div>
      )}
      {session.km !== undefined && (
        <div>
          <dt>Distance</dt>
          <dd>{session.km} km</dd>
        </div>
      )}
      {!race && (
        <div>
          <dt>
            {/* The plan prints one pace for it, and that is the easy part's. */}
            {/ with (half )?marathon pace$/.test(session.name)
              ? "Easy pace"
              : "Pace"}
          </dt>
          <dd>
            {session.kind === "long" && session.pace === undefined
              ? "Easy"
              : paceOf(session)}
          </dd>
        </div>
      )}
    </dl>
  );
}

/** "6:31 to 7:20 /km", or "By feel". A long run's own line is its time. */
function paceOf(session: SiteSession): string {
  if (session.kind !== "long" || !session.pace) return session.line;
  const [fast, slow] = session.pace;
  return fast === slow
    ? `${formatClock(fast)} /km`
    : `${formatClock(fast)} to ${formatClock(slow)} /km`;
}

/** The chosen session, beside the plan or under its week. */
export default function SessionPanel({
  plan,
  place,
  photo = false,
}: {
  plan: SitePlan;
  place: PlanPlace;
  photo?: boolean;
}) {
  const day = plan.plan[place.week - 1].days.find((d) => d.key === place.day);
  if (!day) return null;
  const session = day.sessions[0];
  const when = `Week ${String(place.week)} · ${formatWeekdayDayMonth(parseLocalDate(day.date))}`;
  const head = (
    <>
      <p className="session-when">{when}</p>
      <h3 className="site-session">
        {/* "3 × 8 min" stays on one line. */}
        {session.name.replace(/\d+ × \d+ min$/, (dose) =>
          dose.replaceAll(" ", "\u00a0")
        )}
      </h3>
    </>
  );
  return (
    <div
      className={photo ? "session-panel site-card" : "session-panel"}
      data-kind={session.kind}
    >
      {photo ? (
        <div className="session-cover">
          <SportPhoto {...photoOf(session)} alt="" sizes="360px" />
          <div>{head}</div>
        </div>
      ) : (
        head
      )}
      <div className="session-body">
        <p>{aboutSession(session)}</p>
        <SessionFacts session={session} />
      </div>
    </div>
  );
}
