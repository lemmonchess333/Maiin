import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import SiteLink from "@/website/chrome/SiteLink";
import { sitePage } from "@/website/sitePages";

/** The top of a calculator's page: the way back up, what it answers, and
 *  one line on how. Short, so the calculator is in the first screen. */
export default function ToolOpening({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="site-container tool-opening">
      <nav aria-label="Breadcrumb">
        <SiteLink to={sitePage("tools").path} className="site-link">
          <ArrowLeft className="size-[18px]" aria-hidden="true" />
          Calculators
        </SiteLink>
      </nav>
      <div className="tool-opening-words mt-2 md:mt-4">
        <SiteHeadline className="site-h1--named max-w-[12em]">
          {title}
        </SiteHeadline>
        <p className="site-lede">{children}</p>
      </div>
    </div>
  );
}
