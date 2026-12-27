import { ArrowRight } from "lucide-react";
import SiteLink from "@/website/chrome/SiteLink";
import { FREE_DAYS, PRICES } from "@/website/copy";
import { WEEK6, inWords } from "@/website/home/facts";
import PlatePhoto from "@/website/parts/PlatePhoto";
import { DAY_NAME } from "@/website/parts/weekDays";
import { sitePage } from "@/website/sitePages";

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
              <span
                className="free-day site-session"
                data-kind={day.sessions[0].kind}
                aria-hidden="true"
              >
                {day.sessions[0].short}
              </span>
              <span>
                <span className="sr-only">{DAY_NAME[day.key]}: </span>
                Free
              </span>
            </li>
          ))}
          <li data-pro="">
            <span className="free-day">
              <PlatePhoto alt="" sizes="160px" />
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
            a calorie target that adapts to you, longer race plans and charts
            past 3 months.
          </p>
          <div>
            <p className="flex items-baseline gap-2.5">
              <b className="site-figure">{PRICES.yearly}</b>{" "}
              <span className="text-xl">a year</span>
            </p>
            <p className="site-lede mt-2 text-muted-foreground">
              or {PRICES.monthly} a month. For new subscribers the first{" "}
              {inWords(FREE_DAYS)} days are free, which is one week like this.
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
