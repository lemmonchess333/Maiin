import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { LIT_PAGE_INK } from "@/components/auth/inlineLink";
import { HEALTH_CONSENT_COPY } from "@/lib/healthConsent";
import { cn } from "@/lib/utils";

/**
 * The Privacy Policy, from the health-details agreement (Priv1 call 1):
 * agreeing is informed only if the policy can be read first. Both route
 * sets that ask (setup's, and the agreement's own) serve /privacy, and its
 * Back returns to the question. The link's name is its visible words.
 */
export default function HealthConsentPolicyLink() {
  return (
    <Link
      to="/privacy"
      className={cn(
        "inline-flex items-center gap-1.5 min-h-11 text-base font-semibold link-inline hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm",
        LIT_PAGE_INK
      )}
    >
      {HEALTH_CONSENT_COPY.policy}
      <ChevronRight className="size-[16px]" aria-hidden="true" />
    </Link>
  );
}
