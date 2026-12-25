import type { Question } from "@/website/parts/Questions";
import { WEB_ACCOUNT } from "@/website/switches";

/** What a visitor asks before paying. The card's answers are here only
 *  with the owner's switches (`switches.ts`). */
export const QUESTIONS: readonly Question[] = [
  {
    id: "need-pro",
    q: "Do I need Pro?",
    a: "Not to train. Plans up to 10K, the workout log, GPS runs and the food log are free for as long as you use them.",
  },
  {
    id: "cancel",
    q: "How do I cancel?",
    a: (
      <>
        If you bought it in the app: Settings on your iPhone, your name,
        Subscriptions, Tropos.
        {WEB_ACCOUNT && (
          <>
            {" "}
            If you paid here by card:{" "}
            <a href="/account" className="site-inline-link">
              troposfit.com/account
            </a>
            , at any time.
          </>
        )}
      </>
    ),
  },
  {
    id: "after-cancelling",
    q: "What if I cancel half way through?",
    a: "You keep Pro until the end of the time you’ve paid for. After that everything you logged stays, and charts go back to three months.",
  },
  {
    id: "race-plan",
    q: "What happens to a race plan if I stop?",
    a: "A 5K or 10K plan carries on. A longer one keeps its dates and race day, but most weeks after the first need Pro. The first week of your first longer plan is free.",
  },
  {
    id: "refund",
    q: "Can I get a refund?",
    a: (
      <>
        Apple decides refunds for what you buy in the app, at{" "}
        <a href="https://reportaproblem.apple.com" className="site-inline-link">
          reportaproblem.apple.com
        </a>
        .
        {WEB_ACCOUNT &&
          " If you paid here by card, email support@troposfit.com within 14 days of paying, or of a yearly renewal, for a full refund."}
      </>
    ),
  },
];
