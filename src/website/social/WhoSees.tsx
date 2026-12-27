import { useState } from "react";
import { Check, Minus } from "lucide-react";
import { formatClock } from "@/utils/formatters";
import { EXAMPLE_RUN } from "@/website/home/exampleRun";
import { sessionOn } from "@/website/home/facts";
import Choice from "@/website/parts/Choice";
import SharedRoute from "@/website/social/SharedRoute";

type Share = "followers" | "public" | "none";

const SHARES = [
  { value: "followers", title: "Share to followers" },
  { value: "public", title: "Make public" },
  { value: "none", title: "Don’t share this one" },
] as const satisfies readonly { value: Share; title: string }[];

/** Who can open the run, by how it was shared. */
const PEOPLE: readonly {
  who: string;
  about: string;
  sees: readonly Share[];
}[] = [
  {
    who: "You",
    about: "The whole route",
    sees: ["followers", "public", "none"],
  },
  {
    who: "Maya",
    about: "You said yes to the follow",
    sees: ["followers", "public"],
  },
  { who: "Alex", about: "Asked to follow you", sees: ["public"] },
  {
    who: "Anyone else",
    about: "On Tropos, or on the web with the link",
    sees: ["public"],
  },
];

/** One run, and who sees it: the finish's own three choices. */
export default function WhoSees() {
  const [share, setShare] = useState<Share>("followers");
  return (
    <section id="privacy" aria-labelledby="who-title" className="site-section">
      <div className="site-container">
        <div className="social-head">
          <h2 id="who-title" className="site-h2">
            You choose who sees it
          </h2>
          <p className="site-lede text-muted-foreground">
            Each session you save asks who it’s for, or goes by the answer you
            set. You approve each new follower, and you can block or report
            anyone.
          </p>
        </div>
        <div className="who">
          <Choice
            label="Share this run"
            options={SHARES}
            value={share}
            onChange={setShare}
          />
          <div className="site-card who-run">
            <SharedRoute shared={share !== "none"} />
            <p className="who-run-says">
              <span className="site-session text-3xl">
                {sessionOn("sat").name}
              </span>
              <span className="text-muted-foreground">
                {EXAMPLE_RUN.km} km in {formatClock(EXAMPLE_RUN.seconds)}, at{" "}
                {formatClock(EXAMPLE_RUN.paceS)} /km
              </span>
            </p>
          </div>
          <ul className="who-people" aria-live="polite">
            {PEOPLE.map((person) => {
              const sees = person.sees.includes(share);
              return (
                <li key={person.who} data-sees={sees || undefined}>
                  <span className="who-mark" aria-hidden="true">
                    {sees ? (
                      <Check className="size-5" strokeWidth={3} />
                    ) : (
                      <Minus className="size-5" />
                    )}
                  </span>
                  <span>
                    <b className="block">{person.who}</b>
                    <span className="text-muted-foreground">
                      {person.about}
                    </span>
                  </span>
                  <span className="who-says">
                    {sees ? "Sees it" : "Doesn’t"}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
        <p className="mt-8 max-w-[44em] text-muted-foreground">
          The first and last 200 m of a shared route are left out unless you
          turn that off, so the map doesn’t end at your front door.
        </p>
      </div>
    </section>
  );
}
