import { useRef, useState, type FormEvent } from "react";
import { CircleAlert } from "lucide-react";
import { APP_STORE_URL } from "@/lib/publicLinks";
import { BEFORE_RELEASE } from "@/website/switches";
import AccountButton from "@/website/account/AccountButton";
import { AppleMark, GoogleMark } from "@/website/account/marks";
import type { AccountControls, AccountView } from "@/website/account/start";

/**
 * The ways into an account the app made: Apple, Google, or an email
 * address and password, in the app's own order. The email form opens on a
 * press, so the two one-tap ways are what a visitor sees first.
 */
export default function SignInCard({
  view,
  controls,
}: {
  view: Pick<AccountView, "busy" | "problem" | "notice">;
  controls: Pick<
    AccountControls,
    "signIn" | "signInWithPassword" | "forgotPassword"
  >;
}) {
  const { busy, notice } = view;
  const [byEmail, setByEmail] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  /** What a press found missing: this page's own, before the server's. */
  const [missing, setMissing] = useState<{
    field: "email" | "password";
    text: string;
  } | null>(null);
  /** Whether the last press was in the email form. */
  const [byEmailLast, setByEmailLast] = useState(false);
  const emailField = useRef<HTMLInputElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);

  const lacks = (field: "email" | "password", text: string) => {
    setMissing({ field, text });
    (field === "email" ? emailField : passwordField).current?.focus();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setByEmailLast(true);
    if (!/^\S+@\S+$/.test(email.trim()))
      return lacks("email", "Enter the email address of your account.");
    if (!password) return lacks("password", "Enter your password.");
    setMissing(null);
    controls.signInWithPassword(email, password);
  };
  const forgot = () => {
    if (busy) return;
    setByEmailLast(true);
    if (!/^\S+@\S+$/.test(email.trim()))
      return lacks("email", "Enter your email address, then press this again.");
    setMissing(null);
    controls.forgotPassword(email);
  };
  const provider = (which: "apple" | "google") => {
    if (busy) return;
    setMissing(null);
    setByEmailLast(false);
    controls.signIn(which);
  };

  const problem = missing?.text ?? (busy ? null : view.problem);
  // Beside what was pressed: under the fields, or above the two buttons.
  const said = (
    <div role="status" className="account-said">
      {problem && (
        <p id="sign-in-problem" className="account-problem">
          <CircleAlert className="size-5" aria-hidden="true" />
          {problem}
        </p>
      )}
      {!problem && notice && <p className="account-notice">{notice}</p>}
    </div>
  );
  return (
    <div className="site-card account-card">
      <h2 className="site-h3">Sign in</h2>
      {!byEmailLast && said}
      <div className="mt-4 grid gap-3">
        <AccountButton
          waiting={busy !== null}
          onClick={() => provider("apple")}
        >
          <AppleMark />
          {busy === "apple" ? "Opening Apple" : "Continue with Apple"}
        </AccountButton>
        <AccountButton
          look="quiet"
          waiting={busy !== null}
          onClick={() => provider("google")}
        >
          <GoogleMark />
          {busy === "google" ? "Opening Google" : "Continue with Google"}
        </AccountButton>
        {!byEmail && (
          <AccountButton
            look="quiet"
            onClick={() => {
              setByEmail(true);
              setByEmailLast(true);
              // The field is drawn before the browser moves on.
              setTimeout(() => emailField.current?.focus());
            }}
          >
            Use your email
          </AccountButton>
        )}
      </div>
      {byEmail && (
        <form className="account-email" noValidate onSubmit={submit}>
          <label htmlFor="account-email">Email</label>
          <input
            ref={emailField}
            id="account-email"
            className="ds-input"
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            aria-invalid={missing?.field === "email"}
            aria-describedby={missing ? "sign-in-problem" : undefined}
            onChange={(event) => setEmail(event.target.value)}
          />
          <div className="flex items-center justify-between">
            <label htmlFor="account-password">Password</label>
            <AccountButton
              look="words"
              aria-pressed={shown}
              onClick={() => setShown(!shown)}
            >
              Show password
            </AccountButton>
          </div>
          <input
            ref={passwordField}
            id="account-password"
            className="ds-input"
            type={shown ? "text" : "password"}
            autoComplete="current-password"
            value={password}
            aria-invalid={missing?.field === "password"}
            aria-describedby={missing ? "sign-in-problem" : undefined}
            onChange={(event) => setPassword(event.target.value)}
          />
          {byEmailLast && said}
          <AccountButton type="submit" waiting={busy !== null}>
            {busy === "email" ? "Signing in" : "Sign in"}
          </AccountButton>
          <AccountButton
            look="words"
            className="mx-auto mt-1"
            waiting={busy !== null}
            onClick={forgot}
          >
            {busy === "reset" ? "Sending a link" : "Forgot password"}
          </AccountButton>
        </form>
      )}
      <p className="account-aside">
        New to Tropos? Accounts start in the{" "}
        {BEFORE_RELEASE ? (
          "iPhone app, which isn’t on the App Store yet"
        ) : (
          <a href={APP_STORE_URL} className="site-inline-link">
            iPhone app
          </a>
        )}
        .
      </p>
    </div>
  );
}
