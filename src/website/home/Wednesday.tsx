import { CalendarClock, Repeat } from "lucide-react";
import { formatClock } from "@/utils/formatters";
import { FACTS } from "@/website/data/facts";
import DayChapter, { DayName } from "@/website/home/DayChapter";
import { sessionOn } from "@/website/home/facts";
import SportPhoto from "@/website/parts/SportPhoto";

/** A made-up meet-up, as a Circle's page draws one. */
const GROUPS = [
  { paceS: 390, who: ["AK", "MC", "You"] },
  { paceS: 435, who: ["JR", "TS"] },
];

/** Wednesday: an easy run is easy, and people can come. */
export default function Wednesday() {
  const session = sessionOn("wed");
  const [fast, slow] = session.pace!;
  return (
    <DayChapter day="wed" word="Wednesday">
      <div className="site-container">
        <div className="wednesday-picture">
          <SportPhoto
            name="home-run-street-crew"
            alt="Three women running down a stone street."
            focus="50% 45%"
            sizes="(min-width: 1200px) 1040px, 100vw"
            className="wednesday-photo"
          />
          <div className="site-card wednesday-card">
            <p className="text-xl font-bold">Wednesday easy run</p>
            <p className="mt-3 flex gap-3">
              <Repeat
                className="mt-1 size-[18px] shrink-0 text-running-strong"
                aria-hidden="true"
              />
              19:00, every Wednesday
            </p>
            <p className="mt-1 flex gap-3 text-muted-foreground">
              <CalendarClock
                className="mt-1 size-[18px] shrink-0"
                aria-hidden="true"
              />
              A reminder goes out the day before
            </p>
            <ul className="wednesday-groups">
              {GROUPS.map((group) => (
                <li key={group.paceS}>
                  <b>{formatClock(group.paceS)} /km</b>
                  <span>
                    <span className="sr-only">
                      {group.who.length} people going
                    </span>
                    {group.who.map((initials) => (
                      <i key={initials} aria-hidden="true">
                        {initials}
                      </i>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
            <p className="site-small mt-3 text-muted-foreground">
              Example names.
            </p>
          </div>
        </div>
        <DayName word="Wednesday" tone="run" className="mt-10 md:mt-14">
          <b>{session.name}</b> {session.km} km
        </DayName>
        <div className="mt-8 grid gap-x-16 gap-y-10 md:mt-12 md:grid-cols-2">
          <div>
            <h3 className="site-h3">Easy means you can still talk</h3>
            <p className="site-lede mt-3 max-w-[32em] text-muted-foreground">
              This one is {session.minutes} minutes at {formatClock(fast)} to{" "}
              {formatClock(slow)} a kilometre, a minute or more slower than race
              pace. Most of a running week should feel like this, so the plan
              keeps it that way.
            </p>
          </div>
          <div>
            <h3 className="site-h3">Train with the people you know</h3>
            <p className="site-lede mt-3 max-w-[32em] text-muted-foreground">
              Start a Circle of up to {FACTS.circleMembers} and plan a run
              together, with a time, a place and pace groups. You choose who
              sees each session.
            </p>
          </div>
        </div>
      </div>
    </DayChapter>
  );
}
