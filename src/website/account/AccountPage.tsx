import { useEffect, useRef, useState } from "react";
import SiteLayout from "@/website/chrome/SiteLayout";
import CheckoutPanel, { HEADLINE_ID } from "@/website/account/CheckoutPanel";
import type { AccountControls, AccountView } from "@/website/account/start";
import { isWebPurchaseToken, webPurchaseToken } from "@/lib/webPurchaseLink";
import { WEB_SELLING } from "@/website/switches";
import "./account.css";

/** Before the script that knows better has arrived. */
const IDLE: AccountControls = {
  signIn: () => {},
  signInWithPassword: () => {},
  forgotPassword: () => {},
  signOut: () => {},
  pay: () => {},
  manage: () => {},
  retry: () => window.location.reload(),
  stop: () => {},
};

/**
 * `/pro/buy` and `/account`. The page's own HTML says it is checking, and
 * nothing of who is signed in or what day it is; `account/start.ts`, with
 * Firebase's sign-in in it, is fetched from here once the page is on
 * screen, and is the only way in to it.
 */
export default function AccountPage({ page }: { page: "buy" | "account" }) {
  const onSale = WEB_SELLING && isWebPurchaseToken(webPurchaseToken());
  const closed = page === "buy" && !onSale;
  const [view, setView] = useState<AccountView>({
    state: closed ? { s: "notOnSale" } : { s: "checking" },
    email: null,
    busy: null,
    problem: null,
    notice: null,
  });
  const [controls, setControls] = useState(IDLE);
  const [today, setToday] = useState<Date | null>(null);

  useEffect(() => {
    if (closed) return;
    let live = true;
    let started: AccountControls | null = null;
    import("@/website/account/start")
      .then(({ startAccount }) => {
        if (!live) return;
        started = startAccount({ page, onSale }, (next) => {
          setToday(new Date());
          setView(next);
        });
        setControls(started);
      })
      .catch(() => {
        // The sign-in could not be fetched, or could not start.
        if (live)
          setView((was) => ({
            ...was,
            state: navigator.onLine
              ? { s: "error", returning: false }
              : { s: "offline" },
          }));
      });
    return () => {
      live = false;
      started?.stop();
    };
  }, [page, onSale, closed]);

  // A new state starts at its headline, read out once, unless the visitor
  // is in the header or the foot. Opening the payment page changes the
  // button alone.
  const name = view.state.s === "leaving" ? "ready" : view.state.s;
  const last = useRef(name);
  useEffect(() => {
    if (last.current === name) return;
    last.current = name;
    const at = document.activeElement;
    const inPage =
      !at || at === document.body || !at.isConnected || !!at.closest("#main");
    if (inPage)
      document.getElementById(HEADLINE_ID)?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [name]);

  return (
    <SiteLayout variant="buying">
      {/* First, since without a script nothing under it will change. */}
      <noscript>
        <p className="site-container site-lede pt-6">
          This page needs JavaScript to sign you in. To cancel, to ask for a
          refund or to get an invoice without it, write to{" "}
          <a href="mailto:support@troposfit.com" className="site-inline-link">
            support@troposfit.com
          </a>
          .
        </p>
      </noscript>
      <CheckoutPanel
        view={view}
        controls={controls}
        page={page}
        onSale={onSale}
        today={today}
      />
    </SiteLayout>
  );
}
