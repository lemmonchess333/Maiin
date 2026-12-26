import type { ComponentType, ReactNode, SVGProps } from "react";
import { HeartPulse, RefreshCw, Shield } from "lucide-react";
import { LIT_PAGE_INK } from "@/components/auth/inlineLink";
import { Card } from "@/components/ui/Card";
import HealthConsentPolicyLink from "@/components/healthConsent/HealthConsentPolicyLink";
import { HEALTH_CONSENT_COPY } from "@/lib/healthConsent";
import { cn } from "@/lib/utils";

function Part({
  icon: Icon,
  heading,
  children,
}: {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  heading: string;
  children: ReactNode;
}) {
  return (
    <div>
      <h2 className="flex items-center gap-2.5 text-h3 font-bold">
        <Icon
          className={cn("size-[21px] shrink-0", LIT_PAGE_INK)}
          aria-hidden="true"
        />
        {heading}
      </h2>
      <p className="mt-1.5 text-base">{children}</p>
    </div>
  );
}

/**
 * What is agreed to, in its three parts, each under a heading that says
 * what the part is (owner, 26 December 2026, DESIGN_DECISIONS §14ba). It
 * was three paragraphs in a row. The sentences are the approved ones, read
 * from `HEALTH_CONSENT_COPY` and not repeated here. What is stored stands on
 * a card: it is what the question is about.
 */
export default function HealthConsentTerms() {
  return (
    <div className="space-y-4">
      <Card tone="flat">
        <Part icon={HeartPulse} heading={HEALTH_CONSENT_COPY.storedHeading}>
          {HEALTH_CONSENT_COPY.stored}
        </Part>
      </Card>
      <Part icon={Shield} heading={HEALTH_CONSENT_COPY.useHeading}>
        {HEALTH_CONSENT_COPY.use}
      </Part>
      <Part icon={RefreshCw} heading={HEALTH_CONSENT_COPY.withdrawHeading}>
        {/* The way there is one name: it never starts a line with ›. */}
        {HEALTH_CONSENT_COPY.withdraw.replace(" ›", "\u00a0›")}
      </Part>
      <HealthConsentPolicyLink />
    </div>
  );
}
