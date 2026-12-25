import type { CSSProperties } from "react";
import { ArrowRight } from "lucide-react";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import SiteLink from "@/website/chrome/SiteLink";
import { CARBS_BY_DAY } from "@/website/data/pro";
import { sessionOn } from "@/website/home/facts";
import { grouped } from "@/website/parts/grouped";
import { DAY_NAME, DAY_SHORT } from "@/website/parts/weekDays";
import { sitePage } from "@/website/sitePages";

const { kcal, freeCarbs } = CARBS_BY_DAY[0];
const MOST = Math.max(...CARBS_BY_DAY.map((day) => day.carbs - freeCarbs));

/** One calorie target for both sports, and where Pro puts the carbs. */
export default function EatForBoth() {
  return (
    <section className="site-section" aria-labelledby="both-food-title">
      <div className="site-container eat-both">
        <div>
          <h2 id="both-food-title" className="site-h2">
            Eating for both
          </h2>
          <p className="site-lede mt-4 text-muted-foreground">
            One daily calorie target, worked out from your body, your goal and
            the lifts and runs in your plan. On free, it splits into protein,
            carbs and fat the same way each day of an ordinary week.
          </p>
          <p className="site-lede mt-4 text-muted-foreground">
            On Pro, the days you train hardest get more of it as carbs and less
            as fat. After 14 days of logging, the target itself follows what you
            eat and how your weight moves.
          </p>
          <SiteLink to={sitePage("pro").path} className="site-link mt-5">
            See what Pro adds
            <ArrowRight className="size-[18px]" aria-hidden="true" />
          </SiteLink>
        </div>
        <figure className="site-card carbs">
          <figcaption>
            <b>Carbs with Pro</b>{" "}
            <span className="text-muted-foreground">
              {grouped(kcal)} {CALORIE_UNIT} every day
            </span>
          </figcaption>
          <ol>
            {CARBS_BY_DAY.map((day) => {
              const more = day.carbs - day.freeCarbs;
              const session = sessionOn(day.key);
              return (
                <li
                  key={day.key}
                  style={
                    { "--more": (more / MOST).toFixed(3) } as CSSProperties
                  }
                >
                  <span className="carbs-day">
                    <span aria-hidden="true">{DAY_SHORT[day.key]}</span>
                    <span className="sr-only">{DAY_NAME[day.key]}</span>{" "}
                    <span>{session.short}</span>
                  </span>{" "}
                  <span className="carbs-bar" aria-hidden="true">
                    {more > 0 && <i />}
                  </span>{" "}
                  <b>
                    {more > 0 ? (
                      <>
                        <span aria-hidden="true">+</span>
                        <span className="sr-only">plus </span>
                        {more}g
                      </>
                    ) : (
                      <span className="font-normal text-muted-foreground">
                        As free
                      </span>
                    )}
                  </b>
                </li>
              );
            })}
          </ol>
          <p className="site-small text-muted-foreground">
            Against the {freeCarbs}g a day this example has on free.
          </p>
        </figure>
      </div>
    </section>
  );
}
