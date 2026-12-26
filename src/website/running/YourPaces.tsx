import PaceFinder from "@/website/running/PaceFinder";

/** One 10K time, and the paces it sets. */
export default function YourPaces() {
  return (
    <section id="paces" aria-labelledby="paces-title" className="site-section">
      <div className="site-container">
        <div className="mb-7 grid gap-x-12 gap-y-4 md:mb-10 lg:grid-cols-2 lg:items-end">
          <h2 id="paces-title" className="site-h2">
            One time sets every pace
          </h2>
          <p className="site-lede max-w-[31em] text-muted-foreground">
            Slide to your own. After a faster race or time trial, Tropos offers
            you new paces.
          </p>
        </div>
        <PaceFinder />
        <p className="mt-5 max-w-[44em] text-muted-foreground">
          A prediction, not a promise. The marathon one is the weakest guess
          from a 10K.
        </p>
      </div>
    </section>
  );
}
