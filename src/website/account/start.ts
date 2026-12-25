/**
 * The account pages, once their script has arrived: who is signed in, what
 * the server says they have, and every press. The pages draw what
 * `onChange` hands them (`AccountPage.tsx`) and hold none of it.
 *
 * This file is fetched by the two pages after they are on screen, never
 * imported, so Firebase's sign-in stays out of every other page.
 */
import { webPurchaseUrl } from "@/lib/webPurchaseLink";
import * as siteAuth from "@/website/account/siteAuth";
import {
  isJustMade,
  type Provider,
  type SignedIn,
  type SiteUser,
} from "@/website/account/signedIn";
import { signInProblem } from "@/website/account/signInWords";
import {
  AccountApiError,
  getManagementLink,
  getWebAccount,
  sendPasswordLink,
} from "@/website/account/webAccountApi";
import {
  POLL_AT_SECONDS,
  checkoutState,
  isReturn,
  type CheckoutState,
  type WebAccount,
} from "@/website/account/webCheckoutState";

/** What is being waited on after a press. */
export type Busy = Provider | "email" | "reset" | "manage" | null;

export interface AccountView {
  state: CheckoutState;
  /** The address of the account signed in. */
  email: string | null;
  busy: Busy;
  /** A press that did not work, in a sentence. */
  problem: string | null;
  /** Something to know that is not a fault. */
  notice: string | null;
}

export interface AccountControls {
  signIn: (which: Provider) => void;
  signInWithPassword: (email: string, password: string) => void;
  forgotPassword: (email: string) => void;
  signOut: () => void;
  pay: () => void;
  manage: () => void;
  retry: () => void;
  stop: () => void;
}

/** What this file reaches for, so a test can stand in for each. */
export interface AccountParts {
  auth: Pick<
    typeof siteAuth,
    | "watchUser"
    | "signInWith"
    | "returnedSignIn"
    | "signInWithPassword"
    | "signOutHere"
    | "deleteJustMade"
  >;
  getWebAccount: typeof getWebAccount;
  getManagementLink: typeof getManagementLink;
  sendPasswordLink: typeof sendPasswordLink;
  go: (url: string) => void;
}

const PARTS: AccountParts = {
  auth: siteAuth,
  getWebAccount,
  getManagementLink,
  sendPasswordLink,
  go: (url) => window.location.assign(url),
};

const NAMES = { apple: "Apple Account", google: "Google Account" } as const;

/** Takes `keys` out of the address, without a new page. */
function dropFromAddress(...keys: string[]): void {
  const url = new URL(window.location.href);
  if (!keys.some((key) => url.searchParams.has(key))) return;
  for (const key of keys) url.searchParams.delete(key);
  window.history.replaceState(window.history.state, "", url);
}

export function startAccount(
  { page, onSale }: { page: "buy" | "account"; onSale: boolean },
  onChange: (view: AccountView) => void,
  parts: AccountParts = PARTS
): AccountControls {
  const { auth } = parts;
  let stopped = false;
  let online = navigator.onLine;
  let known: "unknown" | "out" | "in" = "unknown";
  let user: SiteUser | null = null;
  let account: WebAccount | "loading" | "failed" = "loading";
  const returned = page === "account" && isReturn(window.location.search);
  let polled = 0;
  let leaving = false;
  let busy: Busy = null;
  let problem: string | null = null;
  let notice: string | null = null;
  /** The sign-in under way, or the last one: whether it made an account. */
  let signedIn: Promise<SignedIn | null> = Promise.resolve(null);
  let signedInWith: Provider | null = null;
  /** Counts the reads, so an answer to an older one is dropped. */
  let read = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  // RevenueCat adds the account's id to the address it returns to.
  dropFromAddress("app_user_id");

  const current = (): CheckoutState =>
    checkoutState({
      page,
      online,
      auth: known,
      account,
      returned,
      polled,
      leaving,
      onSale,
    });

  function show(): void {
    if (stopped) return;
    const state = current();
    // Paid, and seen by the server: the address has nothing left to say.
    if (state.s === "paid") dropFromAddress("checkout");
    onChange({ state, email: user?.email ?? null, busy, problem, notice });
  }

  /** Reads the account once. False when another read has taken over. */
  async function ask(): Promise<boolean> {
    const me = ++read;
    const who = user;
    if (!who) return false;
    let answer: WebAccount | "failed";
    try {
      answer = await parts.getWebAccount(await who.token());
    } catch (error) {
      answer = "failed";
      if (error instanceof AccountApiError && error.forPerson)
        problem = error.forPerson;
    }
    // Whether the sign-in made this account is known a moment after the
    // account itself is.
    const made = await signedIn.catch(() => null);
    if (stopped || me !== read) return false;
    if (answer !== "failed" && isJustMade(made, who, answer.hasProfile)) {
      await undo(who);
      return false;
    }
    account = answer;
    return true;
  }

  /** Takes away the account this sign-in has just made. */
  async function undo(who: SiteUser): Promise<void> {
    signedIn = Promise.resolve(null);
    notice = `No Tropos account uses this ${signedInWith ? NAMES[signedInWith] : "account"}. Accounts start in the iPhone app.`;
    // The sign-out that follows a deletion shows the notice. If it cannot
    // be deleted it is only signed out: it is empty either way.
    await auth
      .deleteJustMade(who.uid)
      .catch(() => auth.signOutHere())
      .catch(() => undefined);
  }

  async function open(): Promise<void> {
    clearTimeout(timer);
    account = "loading";
    problem = null;
    show();
    if (!returned) {
      if (await ask()) show();
      return;
    }
    await poll();
  }

  /** Asks now, and again at each of `POLL_AT_SECONDS` until it is paid. */
  async function poll(): Promise<void> {
    const started = Date.now();
    const next = async () => {
      if (!(await ask())) return;
      polled++;
      show();
      const again = POLL_AT_SECONDS[polled];
      const seen = typeof account === "object" && account.source === "web";
      if (seen || again === undefined) return;
      timer = setTimeout(
        () => void next(),
        Math.max(0, started + again * 1000 - Date.now())
      );
    };
    polled = 0;
    await next();
  }

  async function signing(
    how: Busy,
    go: () => Promise<SignedIn | null>
  ): Promise<void> {
    if (busy) return;
    busy = how;
    notice = null;
    show();
    signedInWith = how === "apple" || how === "google" ? how : null;
    signedIn = go();
    try {
      // Null: the page is on its way to Apple or Google.
      if ((await signedIn) === null) return;
      problem = null;
    } catch (error) {
      signedIn = Promise.resolve(null);
      problem = signInProblem(error);
    }
    busy = null;
    show();
  }

  function onUser(next: SiteUser | null): void {
    user = next;
    known = next ? "in" : "out";
    read++;
    leaving = false;
    clearTimeout(timer);
    account = "loading";
    if (next) void open();
    else show();
  }

  const onOnline = () => {
    online = true;
    if (user && typeof account !== "object") void open();
    else show();
  };
  const onOffline = () => {
    online = false;
    show();
  };
  // Back from the payment page or the portal by the browser's own button:
  // the page is as it was left, and what they have may have changed.
  const onPageShow = (event: PageTransitionEvent) => {
    if (!event.persisted) return;
    leaving = false;
    busy = null;
    if (user) void open();
    else show();
  };
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  window.addEventListener("pageshow", onPageShow);

  if (page === "account" || onSale) {
    signedIn = auth.returnedSignIn();
    signedIn.catch((error) => {
      signedIn = Promise.resolve(null);
      problem = signInProblem(error);
      show();
    });
  }
  const unwatch = auth.watchUser(onUser);
  show();

  return {
    signIn: (which) => void signing(which, () => auth.signInWith(which)),
    signInWithPassword: (email, password) =>
      void signing("email", () => auth.signInWithPassword(email, password)),
    forgotPassword: (email) => {
      if (busy) return;
      busy = "reset";
      problem = null;
      notice = null;
      show();
      void parts
        .sendPasswordLink(email.trim())
        .then(() => {
          // The same words whether or not there is an account, so this
          // tells nobody who has one.
          notice = `If an account uses ${email.trim()}, a link to set a password is on its way.`;
        })
        .catch((error: unknown) => {
          problem =
            (error instanceof AccountApiError && error.forPerson) ||
            "Couldn’t send the link. Try again.";
        })
        .finally(() => {
          busy = null;
          show();
        });
    },
    signOut: () => {
      problem = null;
      notice = null;
      void auth.signOutHere();
    },
    pay: () => {
      if (leaving || !user || !onSale) return;
      const who = user;
      leaving = true;
      problem = null;
      show();
      // Read again on the press: Pro may have been bought in the app since
      // the page opened, and then no payment page opens.
      void ask().then((newest) => {
        if (!newest) return;
        // Still "leaving" is somebody the page would offer the price to.
        if (current().s === "leaving")
          parts.go(webPurchaseUrl("yearly", who.uid, who.email ?? ""));
        else {
          leaving = false;
          show();
        }
      });
    },
    manage: () => {
      if (busy || !user) return;
      busy = "manage";
      problem = null;
      show();
      void user
        .token()
        .then(parts.getManagementLink)
        .then((url) => parts.go(url))
        .catch((error: unknown) => {
          busy = null;
          // The server's own words are for somebody with nothing to manage,
          // which a subscriber whose payment was refused is not.
          problem =
            (current().s !== "unpaid" &&
              error instanceof AccountApiError &&
              error.forPerson) ||
            "Couldn’t open your subscription. Try again, or write to support@troposfit.com and we’ll do it for you.";
          show();
        });
    },
    retry: () => {
      if (!user) {
        show();
        return;
      }
      if (returned && polled >= POLL_AT_SECONDS.length) {
        // One more look, not five.
        polled = POLL_AT_SECONDS.length - 1;
        account = "loading";
        show();
        void ask().then((newest) => {
          if (!newest) return;
          polled++;
          show();
        });
        return;
      }
      void open();
    },
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      unwatch();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("pageshow", onPageShow);
    },
  };
}
