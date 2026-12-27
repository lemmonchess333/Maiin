/**
 * The card on Social: the app's own (`ShareCardRenderer`), as the finish
 * screen hands it the example week's Monday. `scripts/website/sharedCard.ts`
 * draws `art/shared-card.webp` from it and `sharedCard.test.tsx` holds the
 * picture's words to it.
 */
import ShareCardRenderer from "@/components/share/ShareCardRenderer";
import { formArtCutoutUrl, sessionLeadArt } from "@/lib/formArtCutouts";
import { formatShortWeekdayDayMonth } from "@/utils/formatters";
import { WEEK6 } from "@/website/data/week";
import { sessionOn } from "@/website/home/facts";
import { CARD_KG } from "@/website/social/cardFacts";

const session = sessionOn("mon");
const lifts = session.exercises ?? [];
const day = WEEK6.days[0].date;
const art = sessionLeadArt(
  lifts.map((lift) => ({ exerciseId: lift.id, name: lift.name }))
);

export const exampleCard = (
  <ShareCardRenderer
    offscreen={false}
    data={{
      unit: "km",
      liftUnit: "kg",
      template: "lift",
      format: "square",
      background: "brand",
      handle: "Robin",
      date: formatShortWeekdayDayMonth(new Date(`${day}T12:00:00`)),
      totalVolumeKg: CARD_KG,
      exerciseCount: lifts.length,
      durationSec: session.minutes * 60,
      headline: `${session.name} done`,
      artSrc: art ? formArtCutoutUrl(art.cutout) : undefined,
    }}
  />
);

/** Every word on it, in order. */
export const wordsOf = (html: string): string[] =>
  html
    .replace(/<[^>]*>/g, "\n")
    .replaceAll("&amp;", "&")
    .replaceAll("&#x27;", "'")
    .split("\n")
    .map((word) => word.trim())
    .filter(Boolean);
