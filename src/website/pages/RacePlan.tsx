import { ArrowRight } from "lucide-react";
import GetTheApp from "@/website/blocks/GetTheApp";
import PageOpening from "@/website/blocks/PageOpening";
import SiteLayout from "@/website/chrome/SiteLayout";
import SiteLink from "@/website/chrome/SiteLink";
import { sitePage, type SitePageKey } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

export interface RacePlanCopy {
  /** The plan's row in the page table. */
  page: Extract<
    SitePageKey,
    "first5k" | "plan5k" | "plan10k" | "planHalf" | "planMarathon"
  >;
  title: string;
  lede: string;
  /** The plan after this one. */
  next: { to: string; label: string };
}

/**
 * One race plan's page, `/race-plans/…`: the five pages people find from a
 * search share this, each with its own plan and words.
 */
export default function RacePlan({ page, title, lede, next }: RacePlanCopy) {
  usePageHead(sitePageHead(sitePage(page)));
  return (
    <SiteLayout>
      <PageOpening title={title} lede={lede}>
        <SiteLink to="/race-plans" className="site-link">
          Every race plan
          <ArrowRight className="size-[18px]" aria-hidden="true" />
        </SiteLink>
      </PageOpening>
      <GetTheApp badge next={next} />
    </SiteLayout>
  );
}
