import { useLayoutEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Mail, Lock, Eye, EyeOff } from "lucide-react";
import { useAuth } from "@/lib/auth";
import {
  friendlyAuthError,
  providerHint,
  duplicateEmailHint,
  isSignInCancelled,
} from "@/lib/authErrors";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import type { AccountFormMessage } from "@/components/auth/AccountFormLead";
import { readLastSignInMethod, type SignInMethod } from "@/lib/signInMethod";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import ForgotPassword, {
  type ForgotPasswordStep,
} from "@/components/auth/ForgotPassword";
import { INLINE_LINK } from "@/components/auth/inlineLink";

/** The mark on the way in this phone last used (Polish2 call 3): with Hide
 *  My Email, signing in another way makes a second, empty account. */
function LastUsed() {
  return (
    <span className="ml-2 shrink-0 whitespace-nowrap rounded-full border border-current/30 px-2 py-0.5 text-xs font-semibold">
      Last used
    </span>
  );
}

/** Google's own G, in its own four colours, as Apple's button carries
 *  Apple's mark (Google's sign-in branding asks for it unchanged). */
function GoogleMark() {
  return (
    <svg className="size-5" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

// One LoadingAction value, so exactly one button shows the spinner and the
// others stay disabled (the Button primitive's loading state only fired on
// the email submit before this).
type LoadingAction = "email" | "google" | "apple" | "reset" | null;

/* A link inside the agreement sentence. Underlined, so it reads as a link
   without relying on colour, on the sentence's own line. */
const AGREEMENT_LINK = cn(INLINE_LINK, "font-medium");

export type AccountFormMode = "signIn" | "signUp";

interface Props {
  /** Sign in to an account, or make one (Save your plan, A6). */
  mode: AccountFormMode;
  initialEmail?: string;
  /** Shown above every way in, before any error (an account just deleted). */
  banner?: ReactNode;
  /** A calm notice that stands until anything else has something to say
   *  (an email change that signed the phone out). */
  standingNotice?: string;
  /** A legal page is opening, with the email as typed (Login keeps it for
   *  the way back). */
  onLegalLink?: (email: string) => void;
  /** A way in is opening. */
  onStart?: () => void;
  /** It closed or failed, after `onStart`; the person is still signed out. */
  onStopped?: () => void;
  /** What the form has to say, or null: the page draws it in place of the
   *  line under its heading (`AccountFormLead`), so the first message
   *  moves no way in and no field. Called before the page is painted. */
  onMessage: (message: AccountFormMessage | null) => void;
}

/**
 * The ways in: Apple, then Google, then the email form (A1a), the one-tap
 * ways on screen before the keyboard can cover them, and the agreement to
 * the Terms under all of them. Sign-in (`Login`) and Save your plan (A6)
 * draw the same form, so a way in fixed on one is fixed on the other.
 */
export default function AccountForm({
  mode,
  initialEmail = "",
  banner,
  standingNotice,
  onLegalLink,
  onStart,
  onStopped,
  onMessage,
}: Props) {
  const {
    signIn,
    signUp,
    signInWithGoogle,
    signInWithApple,
    resetPassword,
    fetchSignInMethods,
  } = useAuth();
  const isSignUp = mode === "signUp";
  const [lastMethod] = useState<SignInMethod | null>(() =>
    readLastSignInMethod()
  );
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  // Whether the page's own notice still stands: until the form has an
  // answer of its own.
  const shownNotice = (!isSignUp && standingNotice) || "";
  const [loadingAction, setLoadingAction] = useState<LoadingAction>(null);
  const isLoading = loadingAction !== null;
  /* A message stays until the next answer replaces it. Clearing it as a
     try began closed its box under the thumb and the answer opened it
     again a second later, so every second try moved the whole form up and
     then down. It dims while the next try is out, and each answer draws it
     afresh (`answer`), so a screen reader hears the same words again. */
  const [answer, setAnswer] = useState(0);
  const showError = (message: string) => {
    haptic("error");
    setError(message);
    setAnswer((n) => n + 1);
  };
  const clearMessages = () => setError("");
  const legalLink = () => onLegalLink?.(email);
  // Switching between making an account and signing in starts the form's
  // messages afresh; the email stays.
  const [shownMode, setShownMode] = useState(mode);
  if (shownMode !== mode) {
    setShownMode(mode);
    setError("");
  }

  /* The message goes to the page, which draws it under its heading. A
     layout effect, so it is in place in the same frame as the answer. */
  const messageKind = error ? "error" : shownNotice ? "notice" : null;
  const messageText = error || shownNotice;
  useLayoutEffect(() => {
    onMessage(
      messageKind
        ? { kind: messageKind, text: messageText, answer, waiting: isLoading }
        : null
    );
  }, [onMessage, messageKind, messageText, answer, isLoading]);
  // Gone with the form, so a page that draws it again starts with none.
  useLayoutEffect(() => () => onMessage(null), [onMessage]);

  /** The forgotten-password screen, open over this form. */
  const [reset, setReset] = useState<ForgotPasswordStep | null>(null);

  /* Asks for the link, and answers with what went wrong, in words, or null.
     Sends a set-password link regardless of how the account was created.
     The server callable (sendPasswordResetLinkCallable) mints the link via
     the Admin SDK, which works for OAuth-only accounts too — completing it
     adds a password provider. This matches Spotify / MyFitnessPal: forgot-
     password always emails a link. */
  const sendResetLink = async (address: string): Promise<string | null> => {
    try {
      await resetPassword(address);
    } catch (err: unknown) {
      // Swallow user-not-found so the flow can't enumerate registered
      // emails; any OTHER failure (network, bad email format) is worth
      // surfacing. The server's own "Too many" line is shown as written:
      // it says whether to wait minutes or until tomorrow, and a generic
      // "Try again" would send someone at the day's limit round in circles.
      const message = err instanceof Error ? err.message : "";
      if (
        !message.includes("user-not-found") &&
        !message.includes("invalid-credential")
      )
        return message.startsWith("Too many")
          ? message
          : friendlyAuthError(message, "Couldn’t send the link. Try again.");
    }
    // The same answer whether or not the account exists.
    return null;
  };

  const handleForgotPassword = async () => {
    if (!email.trim()) {
      haptic("light");
      clearMessages();
      setReset("ask");
      return;
    }
    setLoadingAction("reset");
    const problem = await sendResetLink(email.trim());
    setLoadingAction(null);
    if (problem) {
      showError(problem);
      return;
    }
    haptic("success");
    clearMessages();
    setReset("sent");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoadingAction("email");
    onStart?.();
    try {
      if (isSignUp) {
        await signUp(email, password);
      } else {
        await signIn(email, password);
      }
      clearMessages();
    } catch (err: unknown) {
      onStopped?.();
      const message =
        err instanceof Error ? err.message : "Something went wrong";
      // On a failed password sign-in, a Google/Apple-only account is the most
      // confusing case: "Wrong email or password" implies a wrong password
      // when really there's NO password. If the email is OAuth-only, point to
      // the right button instead. (Skipped on sign-up — nothing to look up.)
      if (!isSignUp && /invalid-credential|wrong-password/.test(message)) {
        const hint = providerHint(await fetchSignInMethods(email));
        if (hint) {
          showError(hint);
          return;
        }
      }
      showError(
        friendlyAuthError(
          message,
          isSignUp
            ? "Couldn’t create your account. Try again."
            : "Couldn’t sign in. Try again."
        )
      );
    } finally {
      setLoadingAction(null);
    }
  };

  /* Shared error surface for the OAuth buttons. The high-value case is
     account-exists-with-different-credential — the duplicate-account trap
     (a friend with an Apple account tapped Google, hit a dead generic
     error, and created a second account). Firebase attaches the colliding
     email to the error; look up its real sign-in methods and steer to the
     right button by name. */
  const surfaceOAuthError = async (err: unknown) => {
    const message = err instanceof Error ? err.message : "Something went wrong";
    // Backing out of the Apple or Google sheet is an answer too: what an
    // earlier try said is no longer about the last thing done.
    if (isSignInCancelled(err)) {
      clearMessages();
      return;
    }
    if (message.includes("account-exists-with-different-credential")) {
      const collidingEmail = (err as { customData?: { email?: string } })
        ?.customData?.email;
      if (collidingEmail) {
        const hint = duplicateEmailHint(
          await fetchSignInMethods(collidingEmail)
        );
        if (hint) {
          showError(hint);
          return;
        }
      }
    }
    showError(friendlyAuthError(message, "Couldn’t sign in. Try again."));
  };

  const handleOAuth = async (
    action: "google" | "apple",
    run: () => Promise<void>
  ) => {
    setLoadingAction(action);
    onStart?.();
    try {
      await run();
      clearMessages();
    } catch (err: unknown) {
      onStopped?.();
      await surfaceOAuthError(err);
    } finally {
      setLoadingAction(null);
    }
  };

  const handleApple = () => void handleOAuth("apple", signInWithApple);
  const handleGoogle = () => void handleOAuth("google", signInWithGoogle);

  return (
    <>
      {/* The form's message is the page's to draw, under its heading
          (`onMessage`). Above every way in, so one from the Apple or
          Google sheet is read where the eye already is. */}
      {banner}

      <div className="space-y-3">
        <Button
          onClick={handleApple}
          loading={loadingAction === "apple"}
          disabled={isLoading && loadingAction !== "apple"}
          fullWidth
          // Apple brand styling: black-on-white in light mode,
          // white-on-black in dark mode. The foreground/background
          // token swap encodes that without a media query.
          className="bg-foreground text-background hover:bg-foreground/90"
          leftIcon={
            <svg className="size-5" viewBox="0 0 24 24" fill="currentColor">
              <path d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.32 2.32-1.55 4.3-3.74 4.25z" />
            </svg>
          }
        >
          Continue with Apple
          {lastMethod === "apple" && <LastUsed />}
        </Button>

        <Button
          onClick={handleGoogle}
          loading={loadingAction === "google"}
          disabled={isLoading && loadingAction !== "google"}
          fullWidth
          variant="outline"
          leftIcon={<GoogleMark />}
        >
          Continue with Google
          {lastMethod === "google" && <LastUsed />}
        </Button>
      </div>

      {/* Divider */}
      <div className="flex items-center gap-3">
        <div className="flex-1 h-px bg-border" />
        <span className="text-xs text-muted-foreground">or</span>
        <div className="flex-1 h-px bg-border" />
      </div>

      {/* Form. When there's an error, the form is aria-describedby
          the error banner so screen-reader users hear the error
          associated with the form rather than as a free-floating
          alert. */}
      <form
        onSubmit={handleSubmit}
        className="space-y-4"
        aria-describedby={error ? "login-error" : undefined}
      >
        <div className="space-y-3">
          <div className="relative">
            <label htmlFor="login-email" className="sr-only">
              Email address
            </label>
            <Mail
              className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              id="login-email"
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              className="ds-input pl-10 pr-4 py-3"
            />
          </div>

          <div>
            <div className="relative">
              <label htmlFor="login-password" className="sr-only">
                Password
              </label>
              <Lock
                className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                aria-describedby={isSignUp ? "login-password-hint" : undefined}
                autoComplete={isSignUp ? "new-password" : "current-password"}
                className="ds-input pl-10 pr-12 py-3"
              />
              {/* size="md" is the iOS HIG 44pt floor — the password
                  toggle is a standalone control inside the input, so
                  the IconButton docs' "sm acceptable only when the
                  parent row provides extra tap area" caveat doesn't
                  apply here. The input already has pr-12, so 44px
                  fits without overlapping typed text. */}
              <IconButton
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                size="md"
                className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground"
                icon={showPassword ? <EyeOff /> : <Eye />}
              />
            </div>
            {isSignUp && (
              <p
                id="login-password-hint"
                className="mt-1.5 text-xs text-muted-foreground"
              >
                At least 6 characters.
              </p>
            )}
          </div>

          {/* Forgot password — sign-in only. Sends a reset link to the
              address typed above and opens its own screen
              (`ForgotPassword`), which says the same either way so it
              can't be used to enumerate emails. With nothing typed, that
              screen asks for the address. */}
          {!isSignUp && (
            <div className="-my-2 text-right">
              <button
                type="button"
                onClick={handleForgotPassword}
                disabled={isLoading}
                className="inline-flex items-center min-h-[44px] -mr-1 px-1 text-sm font-medium text-foreground hover:underline disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-md"
              >
                {loadingAction === "reset"
                  ? "Sending reset link…"
                  : "Forgot password?"}
              </button>
            </div>
          )}
        </div>

        {/* Outlined, as Google's is: the screen's one filled button is
            Continue with Apple, the first way in (A6). Filled as well, the
            two stood at one weight and neither led (owner, 6 December
            2026, DESIGN_GUIDE §14w). */}
        <Button
          type="submit"
          variant="outline"
          loading={loadingAction === "email"}
          disabled={isLoading && loadingAction !== "email"}
          fullWidth
          size="md"
        >
          {isSignUp ? "Create account" : "Sign in"}
          {!isSignUp && lastMethod === "password" && <LastUsed />}
        </Button>
      </form>

      {/* Agreeing to the Terms. App Review 1.2 wants the people who post in
          an app to have agreed to terms that rule out objectionable
          content and abusive users. Every button here can create an
          account: the email form when making one, and Apple and Google the
          first time they are used. So the line sits under all of them. The
          links are the signed-out /terms and /privacy routes. */}
      <p className="text-center text-xs text-muted-foreground">
        By continuing, you agree to the{" "}
        <Link to="/terms" onClick={legalLink} className={AGREEMENT_LINK}>
          Terms
        </Link>{" "}
        and{" "}
        <Link to="/privacy" onClick={legalLink} className={AGREEMENT_LINK}>
          Privacy Policy
        </Link>
        .
      </p>

      {/* Outside the form above: a form cannot hold another. */}
      {reset && (
        <ForgotPassword
          step={reset}
          email={email.trim()}
          send={sendResetLink}
          onClose={(address) => {
            setEmail(address);
            setReset(null);
          }}
        />
      )}
    </>
  );
}
