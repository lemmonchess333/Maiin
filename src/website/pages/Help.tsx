import SiteLayout from "@/website/chrome/SiteLayout";
import PageOpening from "@/website/blocks/PageOpening";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

const EMAIL = "support@troposfit.com";

/** How to reach a person: at the top of `/support`, which App Store
 *  Connect names, and at the foot of `/help`. */
function Contact() {
  return (
    <section
      id="contact"
      className="site-white site-section"
      aria-labelledby="contact-title"
    >
      <div className="site-container grid gap-8 lg:grid-cols-2 lg:gap-16">
        <div>
          <h2 id="contact-title" className="site-h2">
            Write to us
          </h2>
          <p className="site-lede mt-4 max-w-[30em] text-muted-foreground">
            We usually reply within a couple of days.
          </p>
          <a href={`mailto:${EMAIL}`} className="site-button mt-6">
            Email {EMAIL}
          </a>
        </div>
        <div className="space-y-6">
          <div>
            <h3 className="site-h3">What to send</h3>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-muted-foreground">
              <li>What you were doing when it happened</li>
              <li>What you expected and what you saw. A screenshot helps</li>
              <li>Your iPhone model and its iOS version</li>
              <li>The email address on your Tropos account</li>
            </ul>
          </div>
          <div>
            <h3 className="site-h3">Can’t sign in?</h3>
            <p className="mt-3 text-muted-foreground">
              Use{" "}
              <b className="font-semibold text-foreground">Forgot password</b>{" "}
              on the app’s sign-in screen. It works for Google and Apple
              accounts too: it emails you a link that sets a password. Still
              stuck? Write to us from the address on your account.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * troposfit.com/help, and `/support` (`focus="contact"`), which opens on
 * how to reach us: the App Store listing's Support address has to.
 */
export default function Help({ focus }: { focus?: "contact" }) {
  usePageHead(sitePageHead(sitePage(focus ? "support" : "help")));
  return (
    <SiteLayout>
      <PageOpening title="What do you need help with?" />
      <Contact />
    </SiteLayout>
  );
}
