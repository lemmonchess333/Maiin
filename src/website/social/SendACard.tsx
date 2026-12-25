import { sessionOn } from "@/website/home/facts";
import { grouped } from "@/website/parts/grouped";
import card from "@/website/social/art/shared-card.webp";

/** The card is the app's own (`ShareCardRenderer`), drawn from the example
 *  week's Monday and kept as a picture. */
const session = sessionOn("mon");
const lifted = (session.exercises ?? []).reduce(
  (sum, lift) => sum + lift.sets * lift.reps * lift.kg,
  0
);

/** A card as a friend gets it: the picture in a message, and the page its
 *  link opens. */
export default function SendACard() {
  return (
    <section
      id="cards"
      aria-labelledby="cards-title"
      className="site-lavender site-section"
    >
      <div className="site-container card-send">
        <div>
          <h2 id="cards-title" className="site-h2">
            Send a card, even to someone without the app
          </h2>
          <p className="site-lede mt-4 text-muted-foreground">
            Finish a session and send its card in a message. The link under it
            opens that card in a browser, with no app and no account, until you
            delete the session.
          </p>
          <p className="mt-4 text-muted-foreground">
            It shows your first name and the figures on the card. A figure you
            turned off isn’t on the page either, and nor is your route.
          </p>
        </div>
        <figure className="card-thread">
          <img
            src={card}
            alt={`A shared card: ${session.name} done, ${grouped(lifted)} kg lifted in ${String(session.minutes)} min, with a drawing of a barbell squat.`}
            width={960}
            height={960}
            loading="lazy"
            decoding="async"
          />
          <figcaption>
            <span className="card-link">troposfit.com/card/…</span>
            <span className="card-reply">Same again Friday?</span>
          </figcaption>
        </figure>
      </div>
    </section>
  );
}
