/**
 * The signed-out screen: every signed-out visit opens on the welcome
 * screen, a device that has had an account too (DS9 STATUS), and only a
 * screen with a message to give opens on Sign in. Each screen shown is the
 * first rung of the sign-up funnel (auth_screen_viewed).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  act,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";

const h = vi.hoisted(() => ({
  signedInBefore: false,
  signIn: vi.fn(),
  signInWithGoogle: vi.fn(),
  signInWithApple: vi.fn(),
  resetPassword: vi.fn(),
  native: false,
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    signIn: h.signIn,
    signUp: vi.fn(),
    signInWithGoogle: h.signInWithGoogle,
    signInWithApple: h.signInWithApple,
    resetPassword: h.resetPassword,
    fetchSignInMethods: vi.fn(),
  }),
  hasSignedInOnThisDevice: () => h.signedInBefore,
}));
vi.mock("@/lib/lifecycleAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/setupCounts", () => ({ countSetupStep: vi.fn() }));
vi.mock("@/lib/platform", () => ({ isNativePlatform: () => h.native }));

import Login from "../Login";
import { track } from "@/lib/lifecycleAnalytics";
import { countSetupStep } from "@/lib/setupCounts";
import { traceBoot } from "@/lib/bootTrace";

const show = () =>
  render(
    <MemoryRouter>
      <Login />
    </MemoryRouter>
  );
/** The sign-in form, by "Sign in" under Build my week on the welcome. */
const showSignIn = () => {
  const view = show();
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  return view;
};
const screens = () =>
  vi
    .mocked(track)
    .mock.calls.filter(([event]) => event === "auth_screen_viewed")
    .map(([, meta]) => (meta as { screen: string }).screen);

beforeEach(() => {
  vi.clearAllMocks();
  h.signedInBefore = false;
  h.native = false;
  localStorage.clear();
});
afterEach(cleanup);

describe("Login — after an email change", () => {
  it("says why it signed out, and offers the new address", () => {
    // Set by requestEmailChange; confirming the change ends the session.
    localStorage.setItem(
      "tropos-email-change-pending",
      JSON.stringify({ email: "new@example.com", at: Date.now() })
    );
    show();
    // Before: the welcome screen, then "Welcome back" and an empty field
    // that refused the old address.
    expect(
      screen.getByText(
        "Changing your email signs you out once the change is confirmed. Sign in with new@example.com."
      )
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/email/i)).toHaveValue("new@example.com");
    expect(screens()).toEqual(["sign_in"]);
  });
});

describe("Login — after deleting the account", () => {
  it("opens on Sign in, where it says the account is gone", () => {
    // Set by AccountSection just before it signs the phone out.
    h.signedInBefore = true;
    localStorage.setItem("tropos.account_deleted", "1");
    show();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your account and all data have been deleted."
    );
    expect(
      screen.getByRole("heading", { name: "Welcome back" })
    ).toBeInTheDocument();
    expect(screens()).toEqual(["sign_in"]);
  });

  it("says so once: the next visit opens on the welcome", () => {
    h.signedInBefore = true;
    localStorage.setItem("tropos.account_deleted", "1");
    show();
    cleanup();
    show();
    expect(
      screen.getByRole("button", { name: "Build my week" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/account and all data/)).toBeNull();
  });
});

describe("Login — who sees which screen", () => {
  /* The welcome is a dark photograph in either theme, so its button is
     filled in the stage's colours. The theme's fill is near-black in
     light: a dark button on a dark photograph, on the first screen. */
  it("fills Build my week in the stage's colours, not the theme's", () => {
    show();
    const getStarted = screen.getByRole("button", { name: "Build my week" });
    expect(getStarted).toHaveClass("bg-stage-foreground", "text-stage");
    expect(getStarted).not.toHaveClass("bg-foreground");
  });

  it("a first visit opens on the welcome screen, not on Welcome back", () => {
    show();
    expect(
      screen.getByRole("heading", {
        name: "Run. Lift. Or do both.",
      })
    ).toBeInTheDocument();
    expect(screen.queryByText("Welcome back")).toBeNull();
    expect(screen.queryByLabelText(/email/i)).toBeNull();
    expect(screens()).toEqual(["welcome"]);
  });

  /* A6: the account is made at the end of setup, on Save your plan, so
     Build my week opens setup's first question, with no form before it. */
  it("Build my week opens setup, before any account", () => {
    render(
      <MemoryRouter>
        <Routes>
          <Route path="*" element={<Login />} />
          <Route path="/setup" element={<p>Setup</p>} />
        </Routes>
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole("button", { name: "Build my week" }));
    expect(screen.getByText("Setup")).toBeInTheDocument();
    expect(screens()).toEqual(["welcome"]);
  });

  it("Sign in's way for someone with no account opens setup too", () => {
    render(
      <MemoryRouter>
        <Routes>
          <Route path="*" element={<Login />} />
          <Route path="/setup" element={<p>Setup</p>} />
        </Routes>
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.queryByText("Create account")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Get started" }));
    expect(screen.getByText("Setup")).toBeInTheDocument();
  });

  it("counts the welcome on Tropos's server and sends Google nothing of it", () => {
    show();
    expect(vi.mocked(countSetupStep)).toHaveBeenCalledWith("welcome_viewed");
    expect(vi.mocked(track).mock.calls.map(([e]) => e as string)).not.toContain(
      "welcome_viewed"
    );
  });

  it("Sign in opens the sign-in form", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      screen.getByRole("heading", { name: "Welcome back" })
    ).toBeInTheDocument();
    expect(screens()).toEqual(["welcome", "sign_in"]);
  });

  /* DS9 STATUS (owner, on the TestFlight build): signed out on his own
     phone, he never met the photographs, because a device that had had an
     account opened on Sign in. Strava and Nike open on their welcome every
     time no one is signed in. */
  it("a device that has had an account opens on the welcome too", () => {
    h.signedInBefore = true;
    show();
    expect(
      screen.getByRole("heading", {
        name: "Run. Lift. Or do both.",
      })
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/email/i)).toBeNull();
    expect(screens()).toEqual(["welcome"]);
  });

  it("and its Sign in says Welcome back", () => {
    h.signedInBefore = true;
    showSignIn();
    expect(
      screen.getByRole("heading", { name: "Welcome back" })
    ).toBeInTheDocument();
    expect(screens()).toEqual(["welcome", "sign_in"]);
  });

  it("offers Continue setup on Welcome when a fresh signed-out draft exists", () => {
    localStorage.setItem(
      "tropos.onboarding.draft.signedOut",
      JSON.stringify({
        v: 2,
        uid: "(signed out)",
        savedAt: Date.now(),
        draft: { activityConfirmed: true },
      })
    );
    show();
    expect(
      screen.getByRole("button", { name: "Continue setup" })
    ).toBeInTheDocument();
  });

  it("gives focus to the form's heading, whose button has gone with the welcome", () => {
    show();
    expect(document.activeElement).toBe(document.body);
    const signIn = screen.getByRole("button", { name: "Sign in" });
    act(() => signIn.focus());
    fireEvent.click(signIn);
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1, name: "Welcome back" })
    );
  });

  it("lets the sign-in screen return to Welcome via Back to welcome", () => {
    showSignIn();
    expect(
      screen.getByRole("heading", { name: "Welcome back" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to welcome" }));
    expect(
      screen.getByRole("heading", {
        name: "Run. Lift. Or do both.",
      })
    ).toBeInTheDocument();
  });

  it("the funnel tells a device's first welcome from a returning one", () => {
    show();
    cleanup();
    h.signedInBefore = true;
    show();
    const welcomes = vi
      .mocked(track)
      .mock.calls.filter(([event]) => event === "auth_screen_viewed")
      .map(([, meta]) => meta);
    expect(welcomes).toEqual([
      { screen: "welcome", returningDevice: false },
      { screen: "welcome", returningDevice: true },
    ]);
  });
});

/* The welcome stands on photographs of athletes (owner, 2026-11-12), and
   the forms open on a lifter who faces you (DS8). Both carry the lockup. */
describe("Login — what the signed-out screens show", () => {
  it("the welcome carries the lockup over its photographs, in the dark theme", () => {
    const { container } = show();
    expect(screen.getByText("Tropos")).toHaveClass("ds-wordmark");
    const photos = container.querySelector(".welcome-photos");
    // A picture, not content: the words say what Tropos is.
    expect(photos).toHaveAttribute("aria-hidden", "true");
    expect(photos?.querySelector("img")).toHaveAttribute("alt", "");
    // Light words on a dark ground in either theme: the stage's colours,
    // which are fixed, not the theme's.
    expect(
      screen.getByRole("heading", {
        name: "Run. Lift. Or do both.",
      })
    ).toHaveClass("text-stage-foreground");
  });

  it("sign-in opens on the lockup and the lifter", () => {
    const { container } = showSignIn();
    expect(screen.getByText("Tropos")).toHaveClass("ds-wordmark");
    expect(container.querySelector(".signin-figure")).not.toBeNull();
  });
});

/* App Review 1.2: whoever creates an account agrees to the Terms. Every
   button on the form can create one (Apple and Google, the first time they
   are used); Save your plan's form is held to the same line
   (`SaveYourPlan.test.tsx`). */
describe("Login — agreeing to the Terms", () => {
  const AGREEMENT =
    /^By continuing, you agree to the Terms and Privacy Policy\.$/;

  function expectAgreementUnderEveryButton(emailButton: string) {
    const line = screen.getByText(
      (_, el) =>
        el?.tagName === "P" && AGREEMENT.test(el.textContent?.trim() ?? "")
    );
    expect(
      screen.getByRole("link", { name: "Terms" }).getAttribute("href")
    ).toBe("/terms");
    expect(
      screen.getByRole("link", { name: "Privacy Policy" }).getAttribute("href")
    ).toBe("/privacy");
    // Below the email form's submit, Apple and Google: under all of them.
    const submit = document.querySelector('button[type="submit"]');
    expect(submit).toHaveTextContent(emailButton);
    for (const button of [
      submit!,
      screen.getByRole("button", { name: "Continue with Apple" }),
      screen.getByRole("button", { name: "Continue with Google" }),
    ]) {
      expect(
        button.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
  }

  it("is on the sign-in form, where Apple and Google can create an account too", () => {
    showSignIn();
    expectAgreementUnderEveryButton("Sign in");
  });

  it("is not on the welcome screen, where no account can be made", () => {
    show();
    expect(
      screen.getByRole("button", { name: "Build my week" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/By continuing, you agree/)).toBeNull();
    // The welcome screen keeps its own links to both documents.
    expect(
      screen.getByRole("link", { name: "Terms of Service" })
    ).toBeInTheDocument();
  });
});

/* A1a: Apple first, then Google, then the email form under an "or", so
   the one-tap ways in are on screen before the keyboard comes up. */
describe("Login — Apple and Google come before the email form (A1)", () => {
  function expectOrder() {
    const order = [
      screen.getByRole("button", { name: /Continue with Apple/ }),
      screen.getByRole("button", { name: /Continue with Google/ }),
      screen.getByText("or"),
      screen.getByLabelText("Email address"),
      document.querySelector('button[type="submit"]')!,
    ];
    for (let i = 1; i < order.length; i++) {
      expect(
        order[i - 1].compareDocumentPosition(order[i]) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
  }

  it("on Sign in", () => {
    showSignIn();
    expectOrder();
  });
});

describe("Login — a sign-in from here is not Save your plan's", () => {
  it("drops a mark left by a Save your plan sign-in that never came back", async () => {
    // A sign-in sheet opened from Save your plan, then the app was killed.
    localStorage.setItem(
      "tropos.setupSave",
      JSON.stringify({ emailOptIn: false, inviteCode: "", at: Date.now() })
    );
    h.signInWithGoogle.mockResolvedValueOnce(undefined);
    showSignIn();
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Continue with Google" })
      );
    });
    // Without the mark, the account that appears drops the answers given
    // signed out instead of building a plan from someone else's.
    expect(localStorage.getItem("tropos.setupSave")).toBeNull();
  });
});

describe("Login — closing the Google or Apple sheet", () => {
  /* Only the web popup's code was silenced, so a cancel on the phone showed
     Google's or Apple's own sentence as an error. */
  const tap = async (name: string) => {
    showSignIn();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name }));
    });
  };

  it.each([
    [
      "Continue with Google",
      "web popup",
      Object.assign(new Error("Firebase: Error (auth/popup-closed-by-user)."), {
        code: "auth/popup-closed-by-user",
      }),
    ],
    [
      "Continue with Google",
      "native sheet",
      new Error("The user canceled the sign-in flow."),
    ],
    [
      "Continue with Apple",
      "Apple sheet",
      new Error(
        "The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1001.)"
      ),
    ],
  ] as const)(
    "%s, cancelled in the %s, says nothing",
    async (name, _where, error) => {
      const signIn = name.includes("Google")
        ? h.signInWithGoogle
        : h.signInWithApple;
      signIn.mockRejectedValueOnce(error);
      await tap(name);
      expect(screen.queryByRole("alert")).toBeNull();
    }
  );

  it("a sign-in that fails for a reason still says so", async () => {
    h.signInWithGoogle.mockRejectedValueOnce(
      new Error("Firebase: Error (auth/network-request-failed).")
    );
    await tap("Continue with Google");
    expect(screen.getByRole("alert")).toHaveTextContent(/Network issue/);
    // The step list is for the iPhone, where nothing else can be inspected.
    expect(screen.queryByText("Details")).toBeNull();
  });

  it("on the iPhone, a failed sign-in offers what each step did", async () => {
    h.native = true;
    traceBoot("Firebase: failed after 30012 ms (auth/network-request-failed)");
    h.signInWithGoogle.mockRejectedValueOnce(
      new Error("Firebase: Error (auth/network-request-failed).")
    );
    await tap("Continue with Google");
    fireEvent.click(screen.getByText("Details"));
    expect(
      screen.getByRole("list", { name: "What Tropos has done so far" })
    ).toHaveTextContent("auth/network-request-failed");
  });
});

describe("Login — a message stays until the next answer", () => {
  /* The message's box heads the form, so one that closed as a try began
     and opened again when it failed moved every field and button up and
     then down, a second apart. */
  const offline = () =>
    new Error("Firebase: Error (auth/network-request-failed).");
  const tapGoogle = async () => {
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Continue with Google" })
      );
    });
  };

  it("keeps it, dimmed, while the next try is out, then says the new answer", async () => {
    h.signInWithGoogle.mockRejectedValueOnce(offline());
    showSignIn();
    await tapGoogle();
    const first = screen.getByRole("alert");
    expect(first).toHaveTextContent(/Network issue/);
    expect(first).not.toHaveClass("opacity-60");

    let fail: (error: Error) => void = () => {};
    h.signInWithGoogle.mockReturnValueOnce(
      new Promise<void>((_resolve, reject) => {
        fail = reject;
      })
    );
    await tapGoogle();
    // Still there while Google is asked again: nothing under it moves.
    expect(screen.getByRole("alert")).toHaveTextContent(/Network issue/);
    expect(screen.getByRole("alert")).toHaveClass("opacity-60");

    await act(async () => {
      fail(offline());
    });
    const second = screen.getByRole("alert");
    expect(second).toHaveTextContent(/Network issue/);
    expect(second).not.toHaveClass("opacity-60");
    // The same words are drawn afresh, so a screen reader says them again.
    expect(second).not.toBe(first);
  });

  it("drops it when the next try is backed out of", async () => {
    h.signInWithGoogle.mockRejectedValueOnce(offline());
    showSignIn();
    await tapGoogle();
    expect(screen.getByRole("alert")).toBeInTheDocument();

    h.signInWithGoogle.mockRejectedValueOnce(
      Object.assign(new Error("Firebase: Error (auth/popup-closed-by-user)."), {
        code: "auth/popup-closed-by-user",
      })
    );
    await tapGoogle();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  /* The first message used to open a box above Apple's button and push
     every way in and every field down 62 px. It now takes the place of the
     line under the heading, so the page gains nothing above the form. */
  it("takes the place of the line under the heading, adding nothing above the form", async () => {
    showSignIn();
    const stack = () => document.querySelector(".ds-page-stack") as HTMLElement;
    const before = stack().children.length;
    const tagline = screen.getByText("Sign in to your Tropos account.");
    expect(tagline).toBeVisible();

    h.signInWithGoogle.mockRejectedValueOnce(offline());
    await tapGoogle();
    const alert = screen.getByRole("alert");
    expect(alert.closest("[data-account-form-lead]")).toBe(
      tagline.closest("[data-account-form-lead]")
    );
    // The tagline keeps its room, unseen, so the cell is no shorter.
    expect(tagline).toHaveClass("invisible");
    expect(tagline).toHaveAttribute("aria-hidden", "true");
    expect(stack().children.length).toBe(before);
    // The two cross by opacity in the one cell, rather than blink.
    expect(tagline).toHaveClass("opacity-0");
    expect(alert).toHaveClass("starting:opacity-0");
  });

  it("a reset link that went leaves no old error on the form behind it", async () => {
    h.signInWithGoogle.mockRejectedValueOnce(offline());
    h.resetPassword.mockResolvedValue(undefined);
    showSignIn();
    await tapGoogle();
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "alice@example.com" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.getByRole("heading", { name: "Check your inbox" })
    ).toBeInTheDocument();
  });
});

describe("Login — the way in this phone last used (Polish2 call 3)", () => {
  it("marks it, and only it", () => {
    localStorage.setItem("tropos.last_sign_in_method", "apple");
    showSignIn();
    expect(
      screen.getByRole("button", { name: /Continue with Apple/ })
    ).toHaveTextContent("Last used");
    expect(
      screen.getByRole("button", { name: /Continue with Google/ })
    ).not.toHaveTextContent("Last used");
    expect(
      screen.getByRole("button", { name: /^Sign in/ })
    ).not.toHaveTextContent("Last used");
  });

  it("marks the email form for a password sign-in", () => {
    localStorage.setItem("tropos.last_sign_in_method", "password");
    showSignIn();
    expect(screen.getByRole("button", { name: /^Sign in/ })).toHaveTextContent(
      "Last used"
    );
  });

  it("marks nothing on a phone that has none", () => {
    showSignIn();
    expect(screen.queryByText("Last used")).toBeNull();
  });
});

/* The Terms and the Privacy Policy are pages of their own, so reading one
   leaves this screen; Back brings the form back as it was, except the
   password, which is never written down. */
describe("Login — reading the Terms and coming back", () => {
  beforeEach(() => sessionStorage.clear());

  function withLegalPages() {
    return render(
      <MemoryRouter>
        <Routes>
          <Route path="*" element={<Login />} />
          <Route path="/terms" element={<BackLink />} />
          <Route path="/privacy" element={<BackLink />} />
        </Routes>
      </MemoryRouter>
    );
  }

  it("keeps the screen and the email, not the password", () => {
    withLegalPages();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: "sam@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "secret-pass" },
    });
    fireEvent.click(screen.getByRole("link", { name: "Terms" }));
    expect(screen.queryByLabelText(/email/i)).toBeNull();
    expect(JSON.stringify({ ...sessionStorage })).not.toContain("secret-pass");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(
      screen.getByRole("heading", { name: "Welcome back" })
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/email/i)).toHaveValue("sam@example.com");
    expect(screen.getByLabelText("Password")).toHaveValue("");
  });

  it("brings the form back once, not on every later visit", () => {
    withLegalPages();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    fireEvent.click(screen.getByRole("link", { name: "Privacy Policy" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(
      screen.getByRole("heading", { name: "Welcome back" })
    ).toBeInTheDocument();
    cleanup();
    show();
    expect(
      screen.getByRole("button", { name: "Build my week" })
    ).toBeInTheDocument();
  });
});

function BackLink() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(-1)}>
      Back
    </button>
  );
}

/* The reset callable replies the same whether or not the address has an
   account, so the screen says the same either way. What it can refuse is
   the request itself, and its "Too many" line says when to try again. */
describe("Login — Forgot password", () => {
  /* It was an error over the form, for a tap that made no mistake. */
  it("asks for the address on its own screen, with none typed", async () => {
    h.resetPassword.mockResolvedValue(undefined);
    showSignIn();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    });
    expect(h.resetPassword).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    const screenShown = screen.getByRole("dialog", {
      name: "Reset your password",
    });
    const field = within(screenShown).getByLabelText("Email address");
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: "alice@example.com" } });
    await act(async () => {
      fireEvent.submit(field.closest("form")!);
    });
    expect(h.resetPassword).toHaveBeenCalledWith("alice@example.com");
    // Its form is drawn in the page's own: it must not sign in as well.
    expect(h.signIn).not.toHaveBeenCalled();
    expect(
      screen.getByRole("dialog", { name: "Check your inbox" })
    ).toBeInTheDocument();
    // Back on the form, the address is there to sign in with.
    fireEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByLabelText("Email address")).toHaveValue(
      "alice@example.com"
    );
  });

  async function askForReset() {
    showSignIn();
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "alice@example.com" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    });
  }

  it("says a link is on its way only if there is an account", async () => {
    h.resetPassword.mockResolvedValue(undefined);
    await askForReset();
    expect(h.resetPassword).toHaveBeenCalledWith("alice@example.com");
    expect(
      screen.getByText(
        "If an account exists for this address, a reset link is on its way."
      )
    ).toBeInTheDocument();
    expect(screen.getByText("alice@example.com")).toBeInTheDocument();
  });

  it("sends another, and shows the server's own words when it will not", async () => {
    h.resetPassword.mockResolvedValue(undefined);
    await askForReset();
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /^Need another link/ })
      );
    });
    expect(h.resetPassword).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Sent again")).toBeInTheDocument();
    h.resetPassword.mockRejectedValue(
      new Error("Too many reset requests. Try again in a few minutes.")
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Sent again/ }));
    });
    expect(
      screen.getByText("Too many reset requests. Try again in a few minutes.")
    ).toBeInTheDocument();
    // Nothing to tap that would only say the same again.
    expect(
      screen.queryByRole("button", { name: /Need another link|Sent again/ })
    ).toBeNull();
  });

  it("Edit goes back to the address, as it was typed", async () => {
    h.resetPassword.mockResolvedValue(undefined);
    await askForReset();
    fireEvent.click(screen.getByRole("button", { name: "Edit email address" }));
    expect(
      within(screen.getByRole("dialog")).getByLabelText("Email address")
    ).toHaveValue("alice@example.com");
  });

  it("shows the server's line when the address has asked too often today", async () => {
    h.resetPassword.mockRejectedValue(
      new Error(
        "Too many reset requests for this address today. Try again tomorrow."
      )
    );
    await askForReset();
    // Before: "Couldn't send the link. Try again.", which cannot work
    // until tomorrow.
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Too many reset requests for this address today. Try again tomorrow."
    );
  });
});
