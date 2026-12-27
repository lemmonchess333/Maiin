import { describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import CheckoutPanel from "@/website/account/CheckoutPanel";
import type { AccountControls, AccountView } from "@/website/account/start";
import type { CheckoutState } from "@/website/account/webCheckoutState";

const until = "2027-12-24T09:00:00.000Z";
const today = new Date(2026, 11, 24, 12);
type State<S> = Extract<CheckoutState, { s: S }>;
/** A renewal of the website's that was refused, with Pro on from somewhere
 *  and no link of RevenueCat's to it. */
const unpaid = (over: Partial<State<"unpaid">>): State<"unpaid"> => ({
  s: "unpaid",
  by: "web",
  refused: true,
  proOn: true,
  portal: false,
  due: until,
  ...over,
});
const two = (over: Partial<State<"twoPlans">> = {}): State<"twoPlans"> => ({
  s: "twoPlans",
  here: until,
  // Noon where the test runs: the page gives the reader's own day.
  appStore: new Date(2027, 0, 24, 12).toISOString(),
  payment: null,
  portal: true,
  ...over,
});
const EVERY: CheckoutState[] = [
  { s: "checking" },
  { s: "signedOut", returning: false },
  { s: "signedOut", returning: true },
  { s: "noProfile" },
  { s: "ready" },
  { s: "noPlan" },
  { s: "hasApple", renews: true, until, trial: false },
  { s: "hasApple", renews: true, until, trial: true },
  { s: "hasApple", renews: false, until: null, trial: false },
  unpaid({ portal: true }),
  unpaid({}),
  unpaid({ proOn: false }),
  unpaid({ refused: false, proOn: false }),
  unpaid({ by: "app_store", due: null }),
  { s: "hasWeb", renews: true, until, period: "yearly", portal: true },
  { s: "hasWeb", renews: true, until, period: "yearly", portal: false },
  { s: "hasWeb", renews: false, until, period: undefined, portal: true },
  { s: "hasOther" },
  { s: "leaving" },
  { s: "confirming" },
  { s: "paid", until },
  { s: "notSeen" },
  { s: "error", returning: false },
  { s: "error", returning: true },
  { s: "offline" },
  { s: "notOnSale" },
  two(),
  two({ portal: false }),
  two({ here: null, payment: "failed", portal: false }),
  two({ here: null, payment: "due", appStore: null, portal: false }),
];

function draw(state: CheckoutState, page: "buy" | "account" = "buy") {
  const controls = {
    signIn: vi.fn(),
    signInWithPassword: vi.fn(),
    forgotPassword: vi.fn(),
    signOut: vi.fn(),
    pay: vi.fn(),
    manage: vi.fn(),
    retry: vi.fn(),
    stop: vi.fn(),
  } satisfies AccountControls;
  const view: AccountView = {
    state,
    email: "sam@example.com",
    busy: null,
    problem: null,
    notice: null,
  };
  const { container } = render(
    <CheckoutPanel
      view={view}
      controls={controls}
      page={page}
      onSale
      today={today}
    />
  );
  return { controls, text: container.textContent ?? "" };
}

describe("every state", () => {
  it.each(EVERY.map((state) => [state.s, state] as const))(
    "%s has one headline",
    (_, state) => {
      draw(state);
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    }
  );

  it("shows a price to pay only before it is paid", () => {
    for (const state of EVERY) {
      const { text } = draw(state);
      const priced = /£39\.99 a\s*year/.test(text);
      expect([state.s, priced]).toEqual([
        state.s,
        ["ready", "leaving", "signedOut"].includes(state.s),
      ]);
    }
  });

  it("says nothing was charged only before a payment could have been", () => {
    expect(draw({ s: "error", returning: false }).text).toContain(
      "Nothing was charged."
    );
    expect(draw({ s: "error", returning: true }).text).not.toContain("charged");
  });
});

describe("a renewal that was refused", () => {
  const BY_EMAIL =
    "To change your card or cancel, use the link in the payment emails sent to the address you paid with.";

  it("says it is tried again and never that it will not renew", () => {
    for (const proOn of [true, false]) {
      const { text } = draw(unpaid({ proOn }), "account");
      expect(text).toContain("didn’t go through");
      expect(text).toContain("tried again for up to 30 days");
      expect(text).toContain(proOn ? "Pro is still on" : "Pro is off until");
      expect(text).not.toMatch(/won’t renew|free plan|until 24/);
      // What they have, only while they have it.
      expect(text.includes("What you have")).toBe(proOn);
    }
  });

  it("opens the subscription where RevenueCat has a link to it, on both pages, with none to pay", () => {
    for (const page of ["buy", "account"] as const) {
      const { controls } = draw(unpaid({ portal: true }), page);
      const buttons = screen.getAllByRole("button", {
        name: "Change card or cancel",
      });
      fireEvent.click(buttons.at(-1)!);
      expect(controls.manage).toHaveBeenCalledOnce();
      expect(screen.queryByRole("link", { name: /See Pro/ })).toBeNull();
      expect(screen.queryByRole("button", { name: /payment/ })).toBeNull();
    }
  });

  it("names the ways that work where there is no link, even with Pro on from somewhere else", () => {
    for (const state of [
      unpaid({}),
      unpaid({ proOn: false }),
      unpaid({ proOn: false, refused: false }),
      two({ here: null, payment: "failed", portal: false }),
      {
        s: "hasWeb",
        renews: true,
        until,
        period: "yearly",
        portal: false,
      } as const,
    ]) {
      const { text } = draw(state, "account");
      expect(screen.queryByRole("button", { name: /cancel|stop/i })).toBeNull();
      expect(text).not.toContain("Change the card, or cancel");
      expect(text).toContain(BY_EMAIL);
      expect(text).toContain("we’ll cancel it for you. Write to support@");
      cleanup();
    }
  });
});

it("keeps the App Store plan first when there are two, since this one's refund ends it", () => {
  const { controls } = draw(two(), "account");
  expect(screen.getByText("24 January 2027")).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: "Stop the one bought here" })
  );
  expect(controls.manage).toHaveBeenCalledOnce();
});

it("stops the one bought here by hand when there is no link to it", () => {
  const { text } = draw(two({ portal: false }), "account");
  expect(screen.queryByRole("button", { name: /Stop/ })).toBeNull();
  expect(text).toContain("We’ll stop the one bought here and refund");
});

it("promises no refund of a payment that was not taken", () => {
  for (const payment of ["failed", "due"] as const)
    for (const portal of [true, false]) {
      const { text } = draw(two({ here: null, payment, portal }), "account");
      expect(text).not.toMatch(/we’ll refund|paying for Pro twice/i);
      expect(text).toContain(
        payment === "failed" ? "didn’t go through" : "hasn’t arrived yet"
      );
      cleanup();
    }
});

it("does not lead somebody who may have paid back to paying", () => {
  draw({ s: "notSeen" }, "account");
  expect(screen.queryByRole("link", { name: /plan/i })).toBeNull();
});

it("says where a refund is asked for, beside the button that only stops the renewal", () => {
  for (const renews of [true, false]) {
    const { text } = draw(
      { s: "hasWeb", renews, until, period: "yearly", portal: true },
      "account"
    );
    expect(text).toMatch(/within 14 days of\s+paying.*email support@/s);
  }
});

describe("before paying", () => {
  it("puts the terms, then the question, then the button", () => {
    const { text } = draw({ s: "ready" });
    const order = [
      "£39.99 today, then £39.99 every year.",
      "The next payment is on Friday 24 December 2027.",
      "Stop the renewal online at any time.",
      "We email you twice before each renewal.",
      "14 days to change your mind.",
      "There is no free trial here.",
      "I live in the UK",
      "Continue to payment",
    ].map((words) => text.indexOf(words));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("takes nobody to pay until they say they live in the UK", () => {
    const { controls } = draw({ s: "ready" });
    const box = screen.getByRole("checkbox", { name: "I live in the UK" });
    const button = screen.getByRole("button", { name: "Continue to payment" });
    expect(box).not.toBeChecked();
    fireEvent.click(button);
    expect(controls.pay).not.toHaveBeenCalled();
    expect(box).toHaveFocus();
    expect(box).toHaveAccessibleDescription(
      "Tick this to continue. Pro is sold on this website in the UK only."
    );
    fireEvent.click(box);
    expect(box).toHaveAccessibleDescription(
      "Anywhere else, Pro is sold in the app."
    );
    fireEvent.click(button);
    expect(controls.pay).toHaveBeenCalledOnce();
  });
});

describe("signing in by email", () => {
  it("says what is missing, on the field", () => {
    const { controls } = draw({ s: "signedOut", returning: false });
    fireEvent.click(screen.getByRole("button", { name: "Use your email" }));
    const email = screen.getByLabelText("Email");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(email).toHaveFocus();
    expect(email).toBeInvalid();
    fireEvent.change(email, { target: { value: "sam@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "secret" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(controls.signInWithPassword).toHaveBeenCalledExactlyOnceWith(
      "sam@example.com",
      "secret"
    );
  });
});
