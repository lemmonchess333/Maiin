import "./TheTest.css";
import { Fragment, type CSSProperties } from "react";
import { ArrowRight } from "lucide-react";
import { formatClock, formatDuration } from "@/utils/formatters";
import SiteLink from "@/website/chrome/SiteLink";
import { EXAMPLE } from "@/website/data/example";
import type { SitePlan, SiteSession } from "@/website/data/types";
import { inWords, listed } from "@/website/home/facts";
import { FACTS } from "@/website/data/facts";
import { sitePage } from "@/website/sitePages";

/** One bar on the section's line: what it is, how far it goes and, where it
 *  is run in pieces, how many. */
interface Bar {
  name: string;
  /** What is written on the bar, where it is in one piece. */
  says?: string;
  /** Its length, on the line every bar here shares. */
  long: number;
  pieces?: number;
  race?: boolean;
}

interface Test {
  title: string;
  about: string;
  bars: readonly Bar[];
}

const sessions = (plan: SitePlan): SiteSession[] =>
  plan.plan.flatMap((week) => week.days.map((day) => day.sessions[0]));

/** The 5K: the last long set of repeats at the race's own pace, beside the
 *  race. */
function repeats(plan: SitePlan, name: RegExp, one: string): Test {
  const at = plan.plan.findIndex((week) =>
    week.days.some((day) => name.test(day.sessions[0].name))
  );
  const session = sessions(plan).find((one) => name.test(one.name))!;
  const race = sessions(plan).find((one) => one.kind === "race")!;
  const [, count, size] = /^(\d+) × (\d+)/.exec(session.name)!;
  const pieces = Number(count);
  const each = Number(size) >= 100 ? Number(size) / 1000 : Number(size);
  const km = pieces * each;
  // The app rounds a session's pace on its own: 5:18 beside a race at 5:17.
  const near =
    session.pace![0] === race.pace![0]
      ? "the pace"
      : "within a second or two of the pace";
  return {
    title: `${String(km)} km at race pace, in week ${String(at + 1)} of ${String(plan.weeks)}`,
    about: `That week has ${inWords(pieces)} ${one} at ${formatClock(session.pace![0])} /km, ${near} the race asks for, with a rest after each. On the day, the same pace has ${String(race.km! - km)} km more to go and no rests.`,
    bars: [
      {
        name: `Week ${String(at + 1)}, ${session.name.replace(/ at .*/, "")}`,
        long: km,
        pieces,
      },
      {
        name: "The race",
        says: `${String(race.km)} km`,
        long: race.km!,
        race: true,
      },
    ],
  };
}

/** "once", "twice", then "three times". */
const times = (n: number) => ["", "once", "twice"][n] ?? `${inWords(n)} times`;

/** The 10K and the half: every long run, and the race they lead to. A 10K's
 *  go past the race, a half's stop short of it. */
function longRuns(plan: SitePlan): Test {
  const longs = plan.plan.flatMap((week) =>
    week.days
      .filter((day) => day.sessions[0].kind === "long")
      .map((day) => ({
        week: week.week,
        km: day.sessions[0].km!,
        atPace: /half marathon pace/.test(day.sessions[0].name),
      }))
  );
  const race = sessions(plan).find((one) => one.kind === "race")!;
  const past = longs.filter(({ km }) => km > race.km!).length;
  const level = longs.filter(({ km }) => km === race.km).length;
  const paced = longs.filter(({ atPace }) => atPace);
  return {
    ...(past > 0
      ? {
          title: `The long runs go to ${String(plan.longestKm)}\u00a0km, past the race’s ${String(race.km)}`,
          about: `By race day this runner has covered the distance ${times(level)} and gone past it ${times(past)}, all at an easy pace. The faster runs in the week are shorter, and the race puts the two together.`,
        }
      : {
          title: `The long runs go to ${String(plan.longestKm)} km, not ${String(race.km)}`,
          about: `They build for three weeks, then one is shorter, so the next step starts rested. ${
            paced.length > 0
              ? `They are easy running, apart from half marathon pace in part of week ${listed(paced.map(({ week }) => String(week)))}’s.`
              : "All of them are easy running."
          } The rest of the distance is for race day.`,
        }),
    bars: [
      ...longs.map(({ week, km }) => ({
        name: `Week ${String(week)}`,
        says: `${String(km)} km`,
        long: km,
      })),
      {
        name: "The race",
        says: `${String(race.km)} km`,
        long: race.km!,
        race: true,
      },
    ],
  };
}

/** The marathon: its longest run and the race, by the clock. */
function byTheClock(plan: SitePlan): Test {
  const longest = sessions(plan).find(
    (one) => one.kind === "long" && one.km === plan.longestKm
  )!;
  const race = sessions(plan).find((one) => one.kind === "race")!;
  return {
    title: `Why the longest run is ${String(plan.longestKm)} km`,
    about: `Tropos keeps a marathon plan’s long run to about ${inWords(FACTS.marathonLongRunMinutes / 60)} hours at your easy pace. For this runner that is ${String(plan.longestKm)} km. A faster runner covers more in the same time, up to 32 km.`,
    bars: [
      {
        name: "The longest run",
        says: formatDuration(longest.minutes * 60),
        long: longest.minutes,
      },
      {
        name: "The race, predicted",
        says: formatDuration(race.minutes * 60),
        long: race.minutes,
        race: true,
      },
    ],
  };
}

function testOf(plan: SitePlan): Test {
  if (plan.key === "5k") return repeats(plan, /^5 × 800 m/, "800s");
  return plan.key === "marathon" ? byTheClock(plan) : longRuns(plan);
}

/** The one thing each distance is about, drawn to scale: the pace a 5K asks
 *  for, how far a 10K's and a half's long runs go, how long a marathon's
 *  last. */
export default function TheTest({ plan }: { plan: SitePlan }) {
  const { title, about, bars } = testOf(plan);
  const most = Math.max(...bars.map((bar) => bar.long));
  return (
    <section aria-labelledby="test-title" className="site-section pb-0!">
      <div className="site-container">
        <div className="grid gap-x-12 gap-y-4 lg:grid-cols-2 lg:items-end">
          <h2 id="test-title" className="site-h2 max-w-[14em]">
            {title}
          </h2>
          <p className="site-lede max-w-[34em] text-muted-foreground">
            {about}
          </p>
        </div>
        <dl className="the-test" data-many={bars.length > 4 ? "" : undefined}>
          {bars.map((bar) => (
            <Fragment key={bar.name}>
              <dt>{bar.name}</dt>
              <dd
                data-race={bar.race ? "" : undefined}
                style={
                  { "--long": (bar.long / most).toFixed(4) } as CSSProperties
                }
              >
                <span aria-hidden="true">
                  {Array.from({ length: bar.pieces ?? 1 }, (_, i) => (
                    <i key={i} />
                  ))}
                </span>
                {bar.says && <b>{bar.says}</b>}
              </dd>
            </Fragment>
          ))}
        </dl>
        <p className="mt-8 text-muted-foreground">
          Every pace here comes from one 10K in {EXAMPLE.tenK}.{" "}
          <SiteLink to={sitePage("toolPace").path} className="site-link">
            Work out your own paces
            <ArrowRight className="size-[18px]" aria-hidden="true" />
          </SiteLink>
        </p>
      </div>
    </section>
  );
}
