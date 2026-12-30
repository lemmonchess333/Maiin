import { Link } from "react-router-dom";
import { buttonClasses } from "@/components/ui/buttonClasses";
import LegalPage from "@/components/legal/LegalPage";
import {
  REPORT_ADDRESS,
  intimateImageReportHref,
  reportHref,
} from "@/lib/reportMail";

declare const __APP_VERSION__: string;

/**
 * Public support page (account table-stakes pass, 2026-07). Three jobs:
 *  - The Support URL App Store Connect requires — a mailto alone doesn't
 *    qualify; this page lives at <hosting-origin>/support.
 *  - A pre-sign-in support surface (the Settings support row only exists
 *    for signed-in users; a locked-out user needs a public path).
 *  - Where anyone, with an account or without, reports something on
 *    Tropos (`reportMail.ts`).
 * Static, no auth, mirrors the PrivacyPolicy/TermsOfService shell.
 * `public/legal/support.html` says the same about reports, by hand.
 */
export default function Support() {
  const version =
    typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "unknown";
  const mailto = `mailto:${REPORT_ADDRESS}?subject=${encodeURIComponent(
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
            // At the largest text the address is wider than a small phone.
            className: "text-center [overflow-wrap:anywhere]",
          })}
        >
          <span>
            Email support@
            <wbr />
            troposfit.com
          </span>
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
          Report something on Tropos
        </h2>
        <p>
          For a post, comment, profile or photo that shouldn’t be here. You
          don’t need an account. Email {REPORT_ADDRESS} with:
        </p>
        <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
          <li>The link, or the name and where you saw it</li>
          <li>What is wrong with it</li>
          <li>Whether it is about you, or someone you act for</li>
          <li>How to reach you</li>
        </ul>
        <a
          href={reportHref()}
          className={buttonClasses({
            variant: "secondary",
            size: "lg",
            fullWidth: true,
            className: "text-center",
          })}
        >
          Report by email
        </a>
        <p>We review reports within 24 hours.</p>
        <h3 className="pt-2 font-semibold text-foreground">Intimate images</h3>
        <p>
          If an intimate image was shared without consent, we take it down, and
          any copies of it, as soon as we can and no later than 48 hours after
          your report. Tell us where it is, how to reach you, and that:
        </p>
        <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
          <li>It is an intimate image</li>
          <li>You are the person in it, or you act for them</li>
          <li>
            You report it in good faith and, to the best of your knowledge and
            belief, what you say is true
          </li>
        </ul>
        <a
          href={intimateImageReportHref()}
          className={buttonClasses({
            variant: "secondary",
            size: "lg",
            fullWidth: true,
            className: "text-center",
          })}
        >
          Report an intimate image
        </a>
        <p>
          If you disagree with what we did about a report, write to the same
          address and we’ll look at it again. Intimate images go first.
        </p>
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

      <section className="space-y-2">
        <h2 className="text-h3 font-semibold text-foreground">
          Confirming your age
        </h2>
        <p>
          Tropos is for adults. Before it downloads, Apple may ask you to
          confirm that you are 18 or over, with a credit card, a passport, a
          driving licence, a proof-of-age card or a selfie. A debit card doesn’t
          count. Apple asks once, and shows Tropos none of it.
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
