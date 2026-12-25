import "./Hybrid.css";
// The parts below come with their scripts later; their styles come now.
import "@/website/parts/AppScreen.css";
import "@/website/parts/WeekRow.css";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import BothSports from "@/website/hybrid/BothSports";
import later from "@/website/parts/later";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

const Rest = later("the-rest", () => import("@/website/hybrid/Rest"));

/**
 * troposfit.com/hybrid: one week with both sports in it, what the app does
 * when a session is missed, what two reviews say about doing both, and
 * food for the pair. The weeks are the app's own (`hybrid/figures.ts`).
 */
export default function Hybrid() {
  usePageHead(sitePageHead(sitePage("hybrid")));
  return (
    <SiteLayout>
      <BothSports />
      <Rest />
      <GetTheApp
        title="Put both in one week"
        badge
        next={{ to: sitePage("plan10k").path, label: "See the 10K plan" }}
      />
    </SiteLayout>
  );
}
