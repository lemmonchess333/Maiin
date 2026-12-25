import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Check, CircleAlert } from "lucide-react";
import { formatWeekdayDayMonthYear } from "@/utils/formatters";
import { WEB_REFUND_DAYS } from "@/lib/webPlanInformation";
import AccountButton from "@/website/account/AccountButton";
import { yearOfPro } from "@/website/account/yearOfPro";
import { NO_WEB_TRIAL, PRICES } from "@/website/copy";

/** The five terms the law wants together, just above the button: price,
 *  renewal, how to cancel, the reminders and the days to change your mind
 *  (DMCC Act 2024, section 256 and Schedule 23). The long version is
 *  `/pro/information`. */
function terms(today: Date): { id: string; title: string; body: ReactNode }[] {
  return [
    {
      id: "price",
      title: `${PRICES.yearly} today, then ${PRICES.yearly} every year.`,
      body: `That is ${PRICES.yearlyPerMonth}. The least you can pay in total is ${PRICES.yearly}.`,
    },
    {
      id: "renewal",
      title: "It renews until you cancel.",
      body: `The next payment is on ${formatWeekdayDayMonthYear(yearOfPro(today).renewal)}. If the price changes, it changes at a later renewal, and we email you at least 30 days before.`,
    },
    {
      id: "cancel",
      title: "Stop the renewal online at any time.",
      body: "Cancel at troposfit.com/account. No notice needed. Pro stays on until the year you paid for ends.",
    },
    {
      id: "reminders",
      title: "We email you twice before each renewal.",
      body: "About 30 days before, and again 7 to 10 days before.",
    },
    {
      id: "refund",
      title: `${WEB_REFUND_DAYS} days to change your mind.`,
      body: (
        <>
          Email support@troposfit.com within {WEB_REFUND_DAYS} days of paying,
          or of any yearly renewal, for a full refund.{" "}
          <a href="/pro/information#refund" className="site-inline-link">
            The full information
          </a>{" "}
          has the details.
        </>
      ),
    },
  ];
}

/**
 * The terms, the one question and the button. The button is never switched
 * off for want of an answer: pressed without one, it says what is missing
 * and puts the visitor on it.
 */
export default function BeforeYouPay({
  today,
  leaving,
  onPay,
}: {
  today: Date;
  leaving: boolean;
  onPay: () => void;
}) {
  const box = useRef<HTMLInputElement>(null);
  const [inUk, setInUk] = useState(false);
  const [missing, setMissing] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (leaving) return;
    if (!inUk) {
      setMissing(true);
      box.current?.focus();
      return;
    }
    onPay();
  };

  return (
    <form className="site-card account-card" noValidate onSubmit={submit}>
      <h2 className="site-h3">Before you pay</h2>
      <dl className="account-terms">
        {terms(today).map((term) => (
          <div key={term.id}>
            <dt>{term.title}</dt>
            <dd>{term.body}</dd>
          </div>
        ))}
      </dl>
      <p className="account-aside mt-2!">{NO_WEB_TRIAL}</p>
      <label className="account-uk" data-missing={missing ? "" : undefined}>
        <input
          ref={box}
          type="checkbox"
          checked={inUk}
          aria-labelledby="uk"
          aria-describedby={missing ? "uk-missing" : "uk-why"}
          aria-invalid={missing}
          onChange={(event) => {
            setInUk(event.target.checked);
            setMissing(false);
          }}
        />
        <span aria-hidden="true" className="account-tick">
          <Check strokeWidth={3.5} />
        </span>
        <span>
          <span id="uk" className="block font-bold">
            I live in the UK
          </span>
          <span id="uk-why" className="block text-muted-foreground">
            Anywhere else, Pro is sold in the app.
          </span>
        </span>
      </label>
      {missing && (
        <p id="uk-missing" className="account-problem">
          <CircleAlert className="size-5" aria-hidden="true" />
          Tick this to continue. Pro is sold on this website in the UK only.
        </p>
      )}
      <AccountButton type="submit" waiting={leaving}>
        {leaving ? "Opening payment" : "Continue to payment"}
      </AccountButton>
      <div className="account-aside text-center text-balance">
        <p>
          You pay on the next page, run by RevenueCat and Stripe. Card, Apple
          Pay and Google Pay.
        </p>
        <p className="mt-2">
          The seller is Tropos.{" "}
          <a href="/pro/information" className="site-inline-link">
            Read the full information
          </a>
          , with our address, the terms and the cancellation form.
        </p>
      </div>
    </form>
  );
}
