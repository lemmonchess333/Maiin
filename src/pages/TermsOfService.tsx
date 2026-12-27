import LegalBack from "@/components/legal/LegalBack";

/** Whether this build is the website with its checkout on (the owner's
 *  VITE_WEB_ACCOUNT, deploy-hosting.yml). The iPhone app, the preview and
 *  `npm run legal:sync`, which runs outside Vite, never are, so nothing in
 *  the app points at buying on the web. */
function sellsOnThisWebsite(): boolean {
  return (
    typeof import.meta.env !== "undefined" &&
    import.meta.env.VITE_WEB_ACCOUNT === "on"
  );
}

/** Section 4's part for Pro bought by card on troposfit.com. The full
 *  information is the page it links to (src/lib/webPlanInformation.ts). */
function WebsitePurchases() {
  return (
    <>
      <h3 className="pt-2 font-semibold text-foreground">
        Pro bought on troposfit.com
      </h3>
      <p>
        This is for a yearly subscription bought by card on troposfit.com, by
        people who live in the UK. What this section says about Apple does not
        apply to it, and this does:
      </p>
      <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
        <li>
          Tropos sells it to you and Stripe takes the payment, through
          RevenueCat’s checkout. There is no free trial.
        </li>
        <li>
          It renews each year, on the day you subscribed, until you cancel. We
          email you about 30 days before each renewal and again 7 to 10 days
          before.
        </li>
        <li>
          If a renewal payment doesn’t go through, it is tried again for up to
          30 days. If none goes through, the subscription ends and we email you
          to say so.
        </li>
        <li>
          If the price changes, we email you at least 30 days before the renewal
          it applies from, so you can cancel first. It never changes a year you
          have already paid for.
        </li>
        <li>
          You can stop the renewal at any time at{" "}
          <a href="/account" className="underline">
            troposfit.com/account
          </a>
          . Pro stays active until the end of the year you have paid for. If
          that page has no button to cancel, which can happen after a renewal
          payment has failed, use the link in the payment emails sent to the
          address you paid with, or write to support@troposfit.com and we’ll
          cancel it for you.
        </li>
        <li>
          You can cancel for a full refund within 14 days of subscribing, and
          within 14 days of each yearly renewal, for any reason. Write to
          support@troposfit.com. Within 14 days we refund the card or wallet you
          paid with. We take nothing off for the days you used Pro, and Pro
          turns off.
        </li>
        <li>
          Deleting your account or the app does not cancel it, so cancel it
          first.
        </li>
        <li>
          Our address, the cancellation form and the rest of what you should
          know before you buy are on{" "}
          <a href="/pro/information" className="underline">
            the information page
          </a>{" "}
          and in the email that confirms your purchase.
        </li>
      </ul>
    </>
  );
}

export default function TermsOfService() {
  return (
    <main className="min-h-screen bg-background pt-[var(--safe-top)] pl-[var(--safe-left)] pr-[var(--safe-right)]">
      <div className="max-w-md md:max-w-lg lg:max-w-2xl mx-auto px-4 py-6 space-y-6">
        <LegalBack />

        <div>
          <h1 className="text-h1 leading-tight tracking-tight font-extrabold text-foreground break-words">
            Terms of Service
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Last updated: December 2026
          </p>
        </div>

        <div className="space-y-6 max-w-prose text-body text-foreground/80 leading-relaxed">
          <section className="space-y-2">
            <h2 className="text-h3 font-semibold text-foreground">
              1. Acceptance of Terms
            </h2>
            <p>
              By creating an account or using Tropos ("the App"), you agree to
              these Terms of Service. If you do not agree, do not use the App.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-h3 font-semibold text-foreground">
              2. Eligibility
            </h2>
            <p>
              You must be at least 18 years old to use Tropos. By using the App,
              you represent that you meet this age requirement.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-h3 font-semibold text-foreground">
              3. Account Responsibilities
            </h2>
            <p>
              You are responsible for maintaining the security of your account
              credentials and for all activity that occurs under your account.
              Notify us immediately if you suspect unauthorized access.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-h3 font-semibold text-foreground">
              4. Subscriptions &amp; Payments
            </h2>
            <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
              <li>
                Tropos is free to use. Tropos Pro is an optional paid
                subscription.
              </li>
              <li>
                Pro is offered as a monthly or a yearly auto-renewing
                subscription, bought through Apple’s In-App Purchase. The price
                and billing period are shown before you confirm.
              </li>
              <li>
                Payment is charged to your Apple ID account when you confirm the
                purchase. Where a free trial is offered, it becomes a paid
                subscription when it ends, unless you cancel at least 24 hours
                before it ends.
              </li>
              <li>
                A subscription renews automatically at the end of each billing
                period unless auto-renew is turned off at least 24 hours before
                the period ends. Your account is charged for the renewal within
                the 24 hours before the period ends.
              </li>
              <li>
                You can manage or cancel your subscription at any time in your
                Apple ID account settings. Cancelling stops the next renewal;
                Pro stays active until the end of the period you have paid for.
              </li>
              <li>
                Refunds are handled by Apple under its own policies. We cannot
                cancel or refund App Store purchases on your behalf.
              </li>
              <li>
                Pro bought in the App Store is also covered by Apple’s own terms
                for App Store purchases.
              </li>
            </ul>
            {sellsOnThisWebsite() && <WebsitePurchases />}
          </section>

          <section className="space-y-2">
            <h2 className="text-h3 font-semibold text-foreground">
              5. Acceptable Use
            </h2>
            <p>You agree not to:</p>
            <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
              <li>Use the App for any unlawful purpose</li>
              <li>
                Post content that is abusive, harassing, defamatory, or
                otherwise objectionable
              </li>
              <li>
                Attempt to gain unauthorized access to the App or its systems
              </li>
              <li>
                Scrape, copy, or redistribute content from the App without
                permission
              </li>
              <li>Impersonate another person or entity</li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-h3 font-semibold text-foreground">
              6. User-Generated Content
            </h2>
            <p>
              Content you share (posts, comments, photos and activity summaries)
              stays yours. You give Tropos a non-exclusive licence to host, show
              and share it in Tropos and on troposfit.com, as your sharing
              choices allow. We may remove content that breaks these Terms.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-h3 font-semibold text-foreground">
              7. Objectionable Content and Abusive Users
            </h2>
            <p>
              Tropos has zero tolerance for objectionable content and abusive
              users. You may not post anything that other people can see,
              whether a post, comment, caption, photo or display name, that:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
              <li>harasses, bullies, threatens or abuses anyone</li>
              <li>is hateful or discriminatory, including slurs</li>
              <li>is sexually explicit</li>
              <li>is violent or graphic, or encourages self-harm</li>
              <li>promotes eating disorders</li>
              <li>is spam, a scam or deliberately misleading</li>
              <li>impersonates another person or organisation</li>
              <li>is otherwise unlawful or objectionable</li>
            </ul>
            <p>
              Tropos filters objectionable language out of what is posted. You
              can report a post, comment or profile, and block the person behind
              it. Reports are reviewed within 24 hours.
            </p>
            <p>
              Content that breaks these rules is removed, and the accounts that
              post it can be suspended or removed from Tropos without notice.
            </p>
            <p>
              If we removed something you posted, or restricted your account,
              you can ask for a review at support@troposfit.com.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-h3 font-semibold text-foreground">
              8. Health Disclaimer
            </h2>
            <p>
              Tropos is a fitness tracking tool, not a medical device. The App
              does not provide medical advice, diagnosis, or treatment.
              AI-generated nutrition and training suggestions are estimates
              only. Always consult a qualified healthcare professional before
              making changes to your diet or exercise routine.
            </p>
            <p>
              You exercise at your own risk; follow the warnings in the app.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-h3 font-semibold text-foreground">
              9. Our Liability to You
            </h2>
            <p>
              Nothing in these Terms takes away your legal rights as a consumer
              (your statutory rights).
            </p>
            <p>
              We are responsible for loss or damage you suffer that is a
              foreseeable result of our breaking these Terms or of our not using
              reasonable care and skill. Loss is foreseeable if it was obvious
              it would happen, or if you and we both knew it might happen when
              you agreed to these Terms.
            </p>
            <p>
              We are not responsible for loss that was not foreseeable, or for
              business losses: Tropos is for personal use. Our total liability
              to you is limited to what you paid for Pro in the 12 months before
              the claim arose, or £100 if that is more.
            </p>
            <p>
              None of this limits or excludes our liability for death or
              personal injury caused by our negligence, for fraud, or for
              anything else the law does not let us limit.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-h3 font-semibold text-foreground">
              10. Account Termination
            </h2>
            <p>
              We may suspend or terminate your account if you violate these
              Terms. You can delete your account at any time from Settings &gt;
              Account &gt; Delete account. We remove your account data and
              login; interrupted cleanup continues in the background. Limited
              security, moderation, and billing records remain for the purposes
              and periods described in our Privacy Policy. Meal photos live on
              your device rather than our servers, so they are cleared from the
              device you delete from; see the Privacy Policy for what that does
              and does not reach.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-h3 font-semibold text-foreground">
              11. Changes to These Terms
            </h2>
            <p>
              We may update these Terms, for example when the law or Tropos
              changes. Before a material change takes effect, we tell you about
              it in the app.
            </p>
            <p>
              If you don’t accept a change, you can cancel Pro or delete your
              account before it takes effect. If you keep using Tropos after
              that, the updated Terms apply.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-h3 font-semibold text-foreground">
              12. Governing Law
            </h2>
            <p>
              These Terms are governed by the law of England and Wales. If you
              live elsewhere in the UK, you can bring a claim in your local
              courts.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-h3 font-semibold text-foreground">
              13. Contact
            </h2>
            <p>
              Tropos is operated by{" "}
              <strong className="text-foreground">Myles Kennedy</strong>,
              trading as Tropos. These Terms are an agreement between you and
              him.
            </p>
            <p>
              For questions about these Terms, contact us at
              support@troposfit.com
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
