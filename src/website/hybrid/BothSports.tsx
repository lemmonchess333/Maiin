import SiteHeadline from "@/website/blocks/SiteHeadline";
import CoverWord from "@/website/parts/CoverWord";
import SportPhoto from "@/website/parts/SportPhoto";

const HALVES = [
  {
    word: "Lifting",
    tone: "lift",
    name: "home-legs-front-squat",
    alt: "A man at the bottom of a front squat.",
    focus: "50% 22%",
  },
  {
    word: "Running",
    tone: "run",
    name: "home-run-long-forest",
    alt: "A man running past trees.",
    focus: "50% 22%",
  },
] as const;

/** How Lift and run opens: the promise, then both sports side by side, each
 *  under its own name and neither larger than the other. */
export default function BothSports() {
  return (
    <section className="both site-container">
      <div className="both-words">
        <SiteHeadline className="site-h1--named">
          Lift and run on the same week
        </SiteHeadline>
        <p className="site-lede text-muted-foreground">
          Most plans treat the other sport as{" "}
          <span className="whitespace-nowrap">rest-day</span> filler. Tropos
          plans both, on the days you choose.
        </p>
      </div>
      <div className="both-halves">
        {HALVES.map((half) => (
          <div key={half.word}>
            <CoverWord word={half.word} tone={half.tone} as="p" />
            <SportPhoto
              name={half.name}
              alt={half.alt}
              sizes="(min-width: 1312px) 612px, 48vw"
              focus={half.focus}
              className="both-photo"
              priority
            />
          </div>
        ))}
      </div>
    </section>
  );
}
