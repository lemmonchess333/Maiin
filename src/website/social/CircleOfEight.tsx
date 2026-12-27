import { useState } from "react";
import { Check, MapPin, Repeat, Users } from "lucide-react";
import { FACTS } from "@/website/data/facts";
import { listed } from "@/website/home/facts";
import { CIRCLE, firstName, initials } from "@/website/social/people";

/** Who has already said they're in: the person who planned it, and one
 *  more. */
const IN = CIRCLE.people.slice(0, 2);

const STEPS = [
  { when: "Wednesday", what: "Maya plans it", more: "a time, a place, a pace" },
  {
    when: "Friday, 08:00",
    what: "A reminder",
    more: "to everyone who’s in",
  },
  { when: "Saturday, 08:00", what: "You run", more: "10 km, together" },
  {
    when: "After it",
    what: "Next Saturday’s is up",
    more: "and everyone is asked again",
  },
] as const;

/** A Circle's eight places, and its run on Saturday, with your own answer
 *  to give. */
export default function CircleOfEight() {
  const [going, setGoing] = useState(true);
  const free = FACTS.circleMembers - CIRCLE.people.length - 1;
  const who = [...(going ? ["You"] : []), ...IN.map(firstName)];
  return (
    <section
      id="circles"
      aria-labelledby="circles-title"
      className="site-white site-section"
    >
      <div className="site-container">
        <div className="social-head">
          <h2 id="circles-title" className="site-h2">
            A Circle of up to {FACTS.circleMembers}
          </h2>
          <p className="site-lede text-muted-foreground">
            Friends, a running group or a gym partner, by invitation. Check in
            on the week, back each other’s check-ins and plan when you’ll next
            train together.
          </p>
        </div>

        <ul className="circle-seats" aria-label={`${CIRCLE.name}, an example`}>
          <li data-in={going || undefined}>
            <span className="circle-face" aria-hidden="true">
              RH
            </span>
            <span className="circle-name">
              You
              {going && <span className="sr-only">, in</span>}
            </span>
          </li>
          {CIRCLE.people.map((name) => {
            const isIn = (IN as readonly string[]).includes(name);
            return (
              <li key={name} data-in={isIn || undefined}>
                <span className="circle-face" aria-hidden="true">
                  {initials(name)}
                </span>
                <span className="circle-name">
                  {firstName(name)}
                  {isIn && <span className="sr-only">, in</span>}
                </span>
              </li>
            );
          })}
          {Array.from({ length: free }, (_, i) => (
            <li key={i} data-free="" aria-hidden="true">
              <span className="circle-face" />
              <span className="circle-name">Free</span>
            </li>
          ))}
        </ul>

        <div className="meetup">
          <div className="meetup-words">
            <h3 className="site-h3">Meet up for a run</h3>
            <p className="mt-3 text-muted-foreground">
              Or for a lift. Give it a time and a place, name the pace groups,
              and repeat it every week if it’s a habit.
            </p>
            <ol className="meetup-steps">
              {STEPS.map((step) => (
                <li key={step.when}>
                  <span className="site-small text-muted-foreground">
                    {step.when}
                  </span>
                  <span>
                    <b>{step.what}</b>{" "}
                    <span className="text-muted-foreground">{step.more}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>

          <div className="site-card meetup-card">
            <p className="meetup-day" aria-hidden="true">
              <span>Feb</span>
              <b>13</b>
              <span>Sat</span>
            </p>
            <div>
              <h4 className="text-xl font-bold">Saturday long run</h4>
              <p className="site-figure meetup-time">08:00</p>
            </div>
            <ul className="meetup-facts">
              <li>
                <MapPin aria-hidden="true" />
                By the clock on the quay
              </li>
              <li>
                <Repeat aria-hidden="true" />
                Every week
              </li>
              <li>
                <Users aria-hidden="true" />
                Pace groups: 6:00, 6:45 and 7:15 /km
              </li>
            </ul>
            <p className="meetup-who" role="status">
              {listed(who)} {who.length === 1 ? "is" : "are"} going
            </p>
            <button
              type="button"
              className={
                going ? "site-button site-button--quiet" : "site-button"
              }
              onClick={() => setGoing((v) => !v)}
            >
              {going ? "Can’t make it" : "I’m in"}
              {!going && <Check className="size-5" aria-hidden="true" />}
            </button>
            <p className="site-small text-muted-foreground">
              Example names. Only your Circle sees the time and the place.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
