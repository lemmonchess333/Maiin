import { ArrowLeft } from "lucide-react";
import SiteLink from "@/website/chrome/SiteLink";
import { sitePage } from "@/website/sitePages";

/** The way back up, above a plan's headline. */
export default function PlansCrumb() {
  return (
    <nav aria-label="Breadcrumb" className="mb-3 md:mb-5">
      <SiteLink to={sitePage("racePlans").path} className="site-link">
        <ArrowLeft className="size-[18px]" aria-hidden="true" />
        Race plans
      </SiteLink>
    </nav>
  );
}
