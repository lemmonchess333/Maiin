import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import CheckoutPanel from "@/website/account/CheckoutPanel";
import type { AccountControls, AccountView } from "@/website/account/start";
import type { CheckoutState } from "@/website/account/webCheckoutState";

const until = "2027-12-24T09:00:00.000Z";
const today = new Date(2026, 11, 24, 12);
const EVERY: CheckoutState[] = [
  { s: "checking" },
  { s: "signedOut", returning: false },
  { s: "signedOut", returning: true },
  { s: "noProfile" },
  { s: "ready" },
  { s: "noPlan" },
  { s: "hasApple", renews: true, until },
  { s: "hasApple", renews: false, until: null },
  { s: "hasWeb", renews: true, until, period: "yearly" },
  { s: "hasWeb", renews: false, until, period: undefined },
  { s: "hasOther" },
  { s: "leaving" },
  { s: "confirming" },
  { s: "paid", until },
  { s: "notSeen" },
  { s: "error", returning: false },
  { s: "error", returning: true },
  { s: "offline" },
  { s: "notOnSale" },
  { s: "twoPlans" },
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

describe("before paying", () => {
  it("puts the terms, then the question, then the button", () => {
    const { text } = draw({ s: "ready" });
    const order = [
      "£39.99 today, then £39.99 every year.",
      "The next payment is on Friday 24 December 2027.",
      "Cancel online at any time.",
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
