import "./WhatIsFree.css";
import { PRICES } from "@/website/copy";

/** What a runner pays for, and what they never do (`racePlanAccess.ts`). */
export default function WhatIsFree({ className = "" }: { className?: string }) {
  return (
    <div className={`what-is-free ${className}`}>
      <h2 className="site-h2">What’s free, and where Pro starts</h2>
      <dl>
        <div>
          <dt>Free</dt>
          <dd>
            Run tracking, 5K and 10K plans to race day, the first week of your
            first longer plan, splits, segments and race day.
          </dd>
        </div>
        <div>
          <dt>Pro</dt>
          <dd>
            Half marathon, marathon and ultra plans after week 1.{" "}
            {PRICES.yearly} a year or {PRICES.monthly} a month.
          </dd>
        </div>
      </dl>
    </div>
  );
}
