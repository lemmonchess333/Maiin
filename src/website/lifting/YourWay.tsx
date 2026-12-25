import { ArrowRight } from "lucide-react";
import SiteLink from "@/website/chrome/SiteLink";
import { sitePage } from "@/website/sitePages";

/** Without the plan, what is free, and from another app. */
export default function YourWay() {
  return (
    <section className="site-white site-section" aria-labelledby="way-title">
      <div className="site-container">
        <h2 id="way-title" className="site-h2">
          Your way when you want it
        </h2>
        <p className="your-way">
          <b>Save a routine</b> and start it any day. Open{" "}
          <b>an empty workout</b> and add lifts as you go. Keep{" "}
          <b>a second gym</b>, and a session fits the kit that’s there. Add{" "}
          <b>your own exercises</b> when the library hasn’t got one.
        </p>
        <div className="coming-from">
          <p className="site-lede text-muted-foreground">
            <b className="font-semibold text-foreground">
              Your plan, your log and your next weights are free.
            </b>{" "}
            Pro keeps every chart back to your first session.
          </p>
          <SiteLink to={sitePage("pro").path} className="site-link">
            See what Pro adds
            <ArrowRight className="size-[18px]" aria-hidden="true" />
          </SiteLink>
        </div>
        <div className="coming-from">
          <p className="site-lede text-muted-foreground">
            <b className="font-semibold text-foreground">
              Coming from Hevy or Strong?
            </b>{" "}
            Open the file either one exports, and your lifts are in your
            history.
          </p>
          <SiteLink to={sitePage("history").path} className="site-link">
            How importing works
            <ArrowRight className="size-[18px]" aria-hidden="true" />
          </SiteLink>
        </div>
      </div>
    </section>
  );
}
