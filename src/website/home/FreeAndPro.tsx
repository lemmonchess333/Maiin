import { ArrowRight } from "lucide-react";
import rigatoni from "@/assets/pro-demo/rigatoni.webp?no-inline";
import SiteLink from "@/website/chrome/SiteLink";
import { FREE_DAYS, PRICES } from "@/website/copy";
import type { DayKey } from "@/website/data/types";
import { WEEK6, inWords } from "@/website/home/facts";
import SportPhoto from "@/website/parts/SportPhoto";
import { DAY_NAME } from "@/website/parts/weekDays";
import type { SitePhotoName } from "@/website/photos";
import { sitePage } from "@/website/sitePages";

const THUMBS: Record<DayKey, { name: SitePhotoName; focus: string }> = {
  mon: { name: "home-legs-back-squat", focus: "50% 24%" },
  tue: { name: "home-run-tempo", focus: "50% 22%" },
  wed: { name: "home-run-street-crew", focus: "30% 45%" },
  thu: { name: "home-rest-coffee", focus: "62% 24%" },
  fri: { name: "home-push-dumbbell-press", focus: "46% 42%" },
  sat: { name: "home-run-long-forest", focus: "50% 22%" },
  sun: { name: "home-rest-laugh", focus: "58% 30%" },
};

/** What the week just told would have cost. */
export default function FreeAndPro() {
  return (
    <section className="site-section" aria-labelledby="free-title">
      <div className="site-container">
        <h2 id="free-title" className="site-h2">
          This whole week is free.{" "}
          <span className="text-muted-foreground">
            Pro reads the photo of dinner.
          </span>
        </h2>
        <ul className="free-week">
          {WEEK6.days.map((day) => (
            <li key={day.key}>
              <SportPhoto
                {...THUMBS[day.key]}
                alt=""
                sizes="(min-width: 768px) 150px, 25vw"
                className="free-thumb"
              />
              <span>
                <span className="sr-only">{DAY_NAME[day.key]}: </span>
                Free
              </span>
            </li>
          ))}
          <li data-pro="">
            <span className="free-thumb">
              <img
                src={rigatoni}
                alt=""
                width={900}
                height={1200}
                loading="lazy"
                decoding="async"
              />
            </span>
            <span>
              <span className="sr-only">A photo of dinner, read: </span>
              Pro
            </span>
          </li>
        </ul>
        <div className="mt-8 grid gap-x-16 gap-y-8 md:mt-12 lg:grid-cols-[1.2fr_1fr]">
          <p className="site-lede max-w-[36em] text-muted-foreground">
            The plan, the log, the runs, the food log and the weekly review cost
            nothing, and there are no adverts. Pro adds meals read from a photo,
            a calorie target that adapts to you, longer race plans and your full
            history.
          </p>
          <div>
            <p className="flex items-baseline gap-2.5">
              <b className="site-figure">{PRICES.yearly}</b>{" "}
              <span className="text-xl">a year</span>
            </p>
            <p className="site-lede mt-2 text-muted-foreground">
              or {PRICES.monthly} a month. The first {inWords(FREE_DAYS)} days
              are free, which is one week like this.
            </p>
            <SiteLink to={sitePage("pro").path} className="site-button mt-6">
              Compare free and Pro
              <ArrowRight className="size-[18px]" aria-hidden="true" />
            </SiteLink>
          </div>
        </div>
      </div>
    </section>
  );
}
