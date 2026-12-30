/**
 * The one line of help beside a report's confirmation, for the reasons
 * where the person reporting may need somebody to talk to.
 *
 * It names a real UK service and what it is there for. It never advises,
 * and never says anything of the person reading it or the one reported.
 * One line at most: a reason with none says nothing.
 */
import type { ReportCategory } from "@/lib/socialApi";

export interface ReportHelp {
  text: string;
  link?: { label: string; href: string };
}

const EMERGENCY: ReportHelp = {
  text: "If someone is in danger now, call 999 in the UK.",
};

const SAMARITANS: ReportHelp = {
  text: "Samaritans will listen, day or night, free on 116 123.",
  link: {
    label: "Contact Samaritans (UK)",
    href: "https://www.samaritans.org/how-we-can-help/contact-samaritan/",
  },
};

const BEAT: ReportHelp = {
  text: "Beat is the UK charity for anyone affected by an eating disorder.",
  link: {
    label: "Support from Beat (UK)",
    href: "https://www.beateatingdisorders.org.uk/",
  },
};

const BULLYING: ReportHelp = {
  text: "The National Bullying Helpline takes calls from adults and children.",
  link: {
    label: "National Bullying Helpline (UK)",
    href: "https://www.nationalbullyinghelpline.co.uk/",
  },
};

const BY_SUB_REASON: Readonly<Record<string, ReportHelp>> = {
  "Someone in danger": EMERGENCY,
  "Child safety": EMERGENCY,
  "Suicide or self-harm": SAMARITANS,
  "Encouraging self-harm": SAMARITANS,
  "Promotes eating disorders": BEAT,
};

export function reportHelp(
  category: ReportCategory,
  subReason: string | null
): ReportHelp | null {
  const own = subReason ? BY_SUB_REASON[subReason] : undefined;
  return own ?? (category === "harassment" ? BULLYING : null);
}
