import { Link } from "react-router-dom";
import { buttonClasses } from "@/components/ui/buttonClasses";
import LegalPage from "@/components/legal/LegalPage";

declare const __APP_VERSION__: string;

/**
 * Public support page (account table-stakes pass, 2026-07). Two jobs:
 *  - The Support URL App Store Connect requires — a mailto alone doesn't
 *    qualify; this page lives at <hosting-origin>/support.
 *  - A pre-sign-in support surface (the Settings support row only exists
 *    for signed-in users; a locked-out user needs a public path).
 * Static, no auth, mirrors the PrivacyPolicy/TermsOfService shell.
 */
export default function Support() {
  const version =
    typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "unknown";
  const mailto = `mailto:support@troposfit.com?subject=${encodeURIComponent(
    `Tropos support, v${version}`
  )}`;

  return (
    <LegalPage title="Support" note="We usually reply within a couple of days.">
      <section className="space-y-3">
        <p>
          Something broken, confusing, or missing? Email us and we’ll get you
          sorted.
        </p>
        <a
          href={mailto}
          className={buttonClasses({
            variant: "neutral",
            size: "lg",
            fullWidth: true,
          })}
        >
          Email support@troposfit.com
        </a>
      </section>

      <section className="space-y-2">
        <h2 className="text-h3 font-semibold text-foreground">
          Help us help you
        </h2>
        <p>Including these makes most issues a one-reply fix:</p>
        <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
          <li>What you were doing when it happened</li>
          <li>What you expected vs. what you saw (screenshots help)</li>
          <li>Your iPhone model and its iOS version</li>
          <li>The email address on your Tropos account</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-h3 font-semibold text-foreground">
          Sign-in problems
        </h2>
        <p>
          Can’t get into your account? Use{" "}
          <span className="text-foreground font-medium">Forgot password</span>{" "}
          on the sign-in screen. It works for Google and Apple accounts too: it
          emails you a link that sets a password. Still stuck? Email us from the
          address on your account.
        </p>
      </section>

      <section className="space-y-1 pt-2 border-t border-border">
        <p className="text-xs text-muted-foreground">
          <Link
            to="/privacy"
            className="relative link-inline after:absolute after:-inset-x-1 after:-inset-y-3.5"
          >
            Privacy Policy
          </Link>{" "}
          ·{" "}
          <Link
            to="/terms"
            className="relative link-inline after:absolute after:-inset-x-1 after:-inset-y-3.5"
          >
            Terms of Service
          </Link>
        </p>
        <p className="text-xs text-muted-foreground">App version {version}</p>
      </section>
    </LegalPage>
  );
}
