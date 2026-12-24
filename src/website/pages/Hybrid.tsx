import "./Hybrid.css";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import BothSports from "@/website/hybrid/BothSports";
import EatForBoth from "@/website/hybrid/EatForBoth";
import RealWeek from "@/website/hybrid/RealWeek";
import Research from "@/website/hybrid/Research";
import WhatMoves from "@/website/hybrid/WhatMoves";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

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
      <RealWeek />
      <WhatMoves />
      <Research />
      <EatForBoth />
      <GetTheApp
        badge
        next={{ to: sitePage("plan10k").path, label: "See the 10K plan" }}
      />
    </SiteLayout>
  );
}
