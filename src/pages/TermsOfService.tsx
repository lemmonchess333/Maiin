import { Link } from "react-router-dom";
import LegalPage from "@/components/legal/LegalPage";

export default function TermsOfService() {
  return (
    <LegalPage
      title="Terms of Service"
      note="Last updated: December 2026"
      contents
    >
      <section className="space-y-2">
        <h2 className="text-h3 font-semibold text-foreground">
          1. Acceptance of Terms
        </h2>
        <p>
          By creating an account or using Tropos ("the App"), you agree to these
          Terms of Service. If you do not agree, do not use the App.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-h3 font-semibold text-foreground">
          2. Eligibility
        </h2>
        <p>
          You must be at least 18 years old to use Tropos. We ask for your year
          of birth when you set up, and if it shows you are under 18 you can’t
          go on. By using the App, you represent that you meet this age
          requirement.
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
        {/* The key facts beside every Pro button link here (TERMS_PRO_ID). */}
        <h2 id="pro" className="text-h3 font-semibold text-foreground">
          4. Subscriptions &amp; Payments
        </h2>
        <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
          <li>
            Tropos is free to use. Tropos Pro is an optional paid subscription.
          </li>
          <li>
            Pro is offered as a monthly or a yearly auto-renewing subscription,
            bought through Apple’s In-App Purchase. The price and billing period
            are shown before you confirm. In the UK the price includes any tax,
            and there is nothing else to pay for Pro.
          </li>
          <li>
            What Pro adds is listed on the screen where you buy it. It is
            digital, and starts as soon as the purchase goes through. It works
            in the Tropos app, which needs iOS 15.4 or later and an internet
            connection.
          </li>
          <li>
            Payment is charged to your Apple ID account when you confirm the
            purchase. Where a free trial is offered, it becomes a paid
            subscription when it ends, unless you cancel at least 24 hours
            before it ends.
          </li>
          <li>
            A subscription renews automatically at the end of each billing
            period unless auto-renew is turned off at least 24 hours before the
            period ends. Your account is charged for the renewal within the 24
            hours before the period ends.
          </li>
          <li>
            You can manage or cancel your subscription at any time in your Apple
            ID account settings. Cancelling stops the next renewal; Pro stays
            active until the end of the period you have paid for. There is no
            minimum term beyond that period.
          </li>
          <li>
            If the price of your subscription goes up, Apple tells you before
            you pay it, so you can cancel first.
          </li>
          <li>
            Refunds are handled by Apple under its own policies. We cannot
            cancel or refund App Store purchases on your behalf.
          </li>
          <li>
            In the UK, you can change your mind within 14 days of subscribing,
            of a free trial ending or of a yearly renewal, from Purchase History
            in your Apple Account. After a trial or a renewal, Apple keeps the
            part of the price for the days you have had.
          </li>
          <li>
            Those 14 days run to the end of the 14th day after the one they
            start on: from 1 January, to the end of 15 January. A monthly
            renewal does not start a new 14 days.
          </li>
          <li>
            To use them, open the App Store on your iPhone and tap your photo or
            initials, then Apps &amp; Purchase History, then Purchase History.
            Choose your Tropos subscription, then Withdraw Transaction. You
            don’t have to give a reason. Pro ends, and Apple pays you back
            within 14 days, the way you paid. Turning off renewal isn’t the
            same: it only stops the next payment.
          </li>
          <li>
            By law, Pro must be as described, fit for purpose and of
            satisfactory quality (Consumer Rights Act 2015). If it isn’t, you
            can ask us to put it right, and you may be due some or all of your
            money back. Section 14 says who we are and how to reach us.
          </li>
          <li>
            Pro bought in the App Store is also covered by Apple’s own terms for
            App Store purchases.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-h3 font-semibold text-foreground">
          5. Acceptable Use
        </h2>
        <p>You agree not to:</p>
        <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
          <li>Use the App for any unlawful purpose</li>
          <li>
            Post content that is abusive, harassing, defamatory, or otherwise
            objectionable
          </li>
          <li>Attempt to gain unauthorized access to the App or its systems</li>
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
          stays yours. You give Tropos a non-exclusive licence to host, show and
          share it in Tropos and on troposfit.com, as your sharing choices
          allow. We may remove content that breaks these Terms.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-h3 font-semibold text-foreground">
          7. Objectionable Content and Abusive Users
        </h2>
        <p>
          Tropos has zero tolerance for objectionable content and abusive users.
          You may not post anything that other people can see, whether a post,
          comment, caption, photo or display name, that:
        </p>
        <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
          <li>harasses, bullies, threatens or abuses anyone</li>
          <li>is hateful or discriminatory, including slurs</li>
          <li>is sexually explicit</li>
          <li>sexually abuses or exploits a child, in words or pictures</li>
          <li>is an intimate image shared without consent</li>
          <li>supports terrorism</li>
          <li>is violent or graphic</li>
          <li>
            encourages, promotes or gives instructions for suicide, self-harm or
            an eating disorder
          </li>
          <li>
            encourages taking a harmful substance, or a harmful amount of any
            substance
          </li>
          <li>
            encourages a stunt or challenge likely to cause serious injury
          </li>
          <li>is spam, a scam or deliberately misleading</li>
          <li>impersonates another person or organisation</li>
          <li>is otherwise unlawful or objectionable</li>
        </ul>
        <p>
          Tropos filters objectionable language and nudity automatically, before
          other people can see what you share. A post, comment or name with a
          word on our list of refused words isn’t shown. Google Cloud Vision
          checks each photo for nudity, and one that fails isn’t kept. These
          checks can be wrong: if one stops something it shouldn’t, write to
          support@troposfit.com and a person will look at it.
        </p>
        <p>
          You can report a post, comment or profile, and block the person behind
          it. You don’t need an account to report something: our{" "}
          <Link to="/support" className="link-inline">
            Support page
          </Link>{" "}
          has an email for it. Reports are reviewed within 24 hours. If you made
          one in the app, a notice there tells you when we have looked at it.
        </p>
        <p>
          When someone reports an intimate image of themselves, or of a person
          they act for, that was shared without consent, we take it down, and
          any copies of it, as soon as we can and no later than 48 hours after
          the report.
        </p>
        <p>
          Content that breaks these rules is removed, and the accounts that post
          it can be restricted, and can be suspended or removed from Tropos. We
          usually tell you in the app when we have removed something you shared
          or restricted your account, and which rule it was about. We don’t when
          telling you could put someone at risk.
        </p>
        <p>
          If we removed something you posted, or restricted your account, you
          can ask for a review at support@troposfit.com, at any time. After 30
          days what we removed may be deleted for good, so write before then if
          you want it put back. Write to the same address to complain about how
          we handled a report, or about anything on Tropos you think is illegal.
          We look at every complaint, and at those about an intimate image
          first.
        </p>
        <p>
          If we remove something you shared, or suspend or close your account,
          in a way that breaks these Terms, you have the right to bring a claim
          against us in court for breach of contract.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-h3 font-semibold text-foreground">
          8. Health Disclaimer
        </h2>
        <p>
          Tropos is a fitness tracking tool, not a medical device. The App does
          not provide medical advice, diagnosis, or treatment. AI-generated
          nutrition and training suggestions are estimates only. Always consult
          a qualified healthcare professional before making changes to your diet
          or exercise routine.
        </p>
        <p>You exercise at your own risk; follow the warnings in the app.</p>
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
          We are responsible for loss or damage you suffer that is a foreseeable
          result of our breaking these Terms or of our not using reasonable care
          and skill. Loss is foreseeable if it was obvious it would happen, or
          if you and we both knew it might happen when you agreed to these
          Terms.
        </p>
        <p>
          We are not responsible for loss that was not foreseeable, or for
          business losses: Tropos is for personal use. Our total liability to
          you is limited to what you paid for Pro in the 12 months before the
          claim arose, or £100 if that is more.
        </p>
        <p>
          None of this limits or excludes our liability for death or personal
          injury caused by our negligence, for fraud, or for anything else the
          law does not let us limit.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-h3 font-semibold text-foreground">
          10. Account Termination
        </h2>
        <p>
          We may suspend or terminate your account if you violate these Terms.
          You can delete your account at any time from Settings &gt; Account
          &gt; Delete account. We remove your account data and login;
          interrupted cleanup continues in the background. Limited security,
          moderation, and billing records remain for the purposes and periods
          described in our Privacy Policy. Meal photos live on your device
          rather than our servers, so they are cleared from the device you
          delete from; see the Privacy Policy for what that does and does not
          reach.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-h3 font-semibold text-foreground">
          11. Changes to These Terms
        </h2>
        <p>
          We may update these Terms, for example when the law or Tropos changes.
          Before a material change takes effect, we tell you about it in the
          app.
        </p>
        <p>
          If you don’t accept a change, you can cancel Pro or delete your
          account before it takes effect. If you keep using Tropos after that,
          the updated Terms apply.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-h3 font-semibold text-foreground">
          12. If You Got Tropos from the App Store
        </h2>
        <p>
          These Terms are between you and us, not Apple. Apple’s standard
          licence for apps covers your right to install and use the app on your
          Apple devices, and we, not Apple, are responsible for the app and what
          is in it.
        </p>
        <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
          <li>
            Support and updates come from us. Apple has no duty to give them.
          </li>
          <li>
            If the app does not do what the law or these Terms promise, you can
            tell Apple, and Apple will refund the price of the app, if you paid
            one. Beyond that, as far as the law allows, Apple owes you nothing
            for the app, and any other claim is ours to deal with.
          </li>
          <li>
            Bring any claim about the app to us, not Apple. That includes a
            claim that it is faulty, that it breaks a law on safety, consumer
            rights or privacy, including how it uses Apple Health, or that it
            copies someone else’s work.
          </li>
          <li>
            You confirm that you are not in a country under a US government
            embargo or one it lists as supporting terrorism, and that you are
            not on a US government list of prohibited or restricted people.
          </li>
          <li>
            Keep to the terms of any other company you use with the app, such as
            your mobile network.
          </li>
          <li>
            Apple and its subsidiaries can enforce these Terms against you, as
            third-party beneficiaries.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-h3 font-semibold text-foreground">
          13. Governing Law
        </h2>
        <p>
          These Terms are governed by the law of England and Wales. If you live
          elsewhere in the UK, you can bring a claim in your local courts.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-h3 font-semibold text-foreground">14. Contact</h2>
        <p>
          Tropos is operated by{" "}
          <strong className="text-foreground">Myles Kennedy</strong>, trading as
          Tropos. These Terms are an agreement between you and him.
        </p>
        <p>
          For questions about these Terms, contact us at support@troposfit.com
        </p>
      </section>
    </LegalPage>
  );
}
