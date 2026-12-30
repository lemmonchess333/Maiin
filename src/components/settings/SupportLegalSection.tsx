import {
  FileText,
  Flag,
  HelpCircle,
  Mail,
  Scale,
  Shield,
  ShieldAlert,
} from "lucide-react";
import AccordionSection from "@/components/AccordionSection";
import { canModerate, useModeratorAccess } from "@/hooks/useModeratorAccess";
import { useUid } from "@/lib/auth";
import { SettingsGroup, SettingsRow } from "./SettingsList";

declare const __APP_VERSION__: string;

// `support@troposfit.com` is a Cloudflare Email Routing forwarder — no
// mailbox lives at troposfit.com itself. Inbound mail forwards to
// troposfit@gmail.com, a dedicated support inbox separate from the
// owner's personal Gmail. PrivacyPolicy.tsx, TermsOfService.tsx,
// Support.tsx and the static public/legal/*.html pages carry the same
// address, so a change to the routing target or the address itself has
// to touch every one of them (legalCopyClaims.test.ts pins the set).
//
// The original address was support@troposfit.com — a domain nobody
// here owned. Swapped to support@troposfit.com once the troposfit.com
// domain was registered and the Cloudflare route verified.

// Pre-filled mailto body gives support a baseline diagnostic snapshot on
// every ticket without asking the user to type it. App version, user
// agent, and a short bug-report scaffold arrive in the same inbox slot as
// the complaint, which roughly halves back-and-forth before a fix.
function buildSupportMailto(): string {
  const version =
    typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "unknown";
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "unknown";
  const body = [
    "Describe what you were doing and what went wrong:",
    "",
    "",
    "---",
    `App version: ${version}`,
    `Device: ${ua}`,
  ].join("\n");
  const subject = `Tropos support, v${version}`;
  return `mailto:support@troposfit.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// Moderation contact — App Store Guideline 1.2 requires a
// published email for reports of objectionable user-generated
// content. Same `support@troposfit.com` Cloudflare forwarder; the
// subject prefix lets the inbox sort moderation tickets from
// general support tickets without a separate alias.
function buildModerationMailto(): string {
  const version =
    typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "unknown";
  const body = [
    "Describe the content you’re reporting and where you saw it:",
    "",
    "",
    "---",
    `App version: ${version}`,
  ].join("\n");
  const subject = `Tropos moderation report, v${version}`;
  return `mailto:support@troposfit.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

interface SupportLegalSectionProps {
  inline?: boolean;
}

export default function SupportLegalSection({
  inline = false,
}: SupportLegalSectionProps = {}) {
  const moderates = canModerate(useModeratorAccess(useUid()));
  return (
    <AccordionSection
      inline={inline}
      icon={<Scale className="size-5 text-primary" />}
      title="Support & legal"
      subtitle="Help, privacy policy, terms"
    >
      <SettingsGroup title="Support">
        <SettingsRow icon={HelpCircle} label="Help" to="/support" />
        <SettingsRow
          icon={Mail}
          label="Email support"
          description={
            <span className="[overflow-wrap:anywhere]">
              support@troposfit.com
            </span>
          }
          href={buildSupportMailto()}
        />
        <SettingsRow
          icon={Flag}
          label="Report objectionable content"
          description="Opens an email to the same address"
          href={buildModerationMailto()}
        />
        {/* An app has no address bar to type the page into. The owner and
            the moderators see this row, and nobody else does. */}
        {moderates && (
          <SettingsRow
            icon={ShieldAlert}
            label="Moderation queue"
            to="/admin/moderation"
          />
        )}
      </SettingsGroup>
      <SettingsGroup title="Legal">
        <SettingsRow icon={Shield} label="Privacy Policy" to="/privacy" />
        <SettingsRow icon={FileText} label="Terms of Service" to="/terms" />
      </SettingsGroup>
    </AccordionSection>
  );
}
