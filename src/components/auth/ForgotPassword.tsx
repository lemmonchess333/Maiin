/**
 * Forgot password, on a screen of its own over the sign-in form (owner, 26
 * December 2026, DESIGN_DECISIONS §14ba). It was one line of small text
 * under the form's heading. `AccountForm` opens it, so sign-in and Save
 * your plan have the same one.
 *
 * Two steps. `ask` takes the address: opened with none typed, or from
 * Edit. `sent` says where the link went and what to do if it has not come.
 *
 * It never says whether an account exists, and it counts nothing down: the
 * server allows two links in five minutes and three a day, and does not say
 * how long is left, so what it answers is shown as written.
 */
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Inbox, Mail, MailCheck, RefreshCw } from "lucide-react";
import { LIT_PAGE_INK } from "@/components/auth/inlineLink";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import BackButton from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { useKeyboardInset } from "@/hooks/useKeyboardInset";
import { useBackDismiss } from "@/lib/backDismiss";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

export type ForgotPasswordStep = "ask" | "sent";

/** How long the row stays quiet after the server says too many: long
 *  enough that the next tap is not the same answer again. */
const QUIET_MS = 60_000;

interface ForgotPasswordProps {
  step: ForgotPasswordStep;
  email: string;
  /** Asks for the link. Answers with what went wrong, in words, or null. */
  send: (email: string) => Promise<string | null>;
  /** Back to the form, with the address as it stands now. */
  onClose: (email: string) => void;
}

export default function ForgotPassword({
  step: firstStep,
  email: firstEmail,
  send,
  onClose,
}: ForgotPasswordProps) {
  const [step, setStep] = useState(firstStep);
  const [email, setEmail] = useState(firstEmail);
  const [busy, setBusy] = useState(false);
  /** The last answer: on `ask` under the field, on `sent` in the row. */
  const [problem, setProblem] = useState("");
  const [sentAgain, setSentAgain] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const titleId = useId();
  const problemId = useId();
  const keyboard = useKeyboardInset(true);
  const close = () => onClose(email);
  useBackDismiss(true, close);
  const trap = useFocusTrap<HTMLDivElement>(true, "overlay");
  const field = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // Each step starts where it is read from: the field to fill in, or the
  // heading that says what happened. After the trap, which takes focus
  // as the screen opens.
  useEffect(() => {
    if (step === "ask") field.current?.focus();
    else heading.current?.focus({ preventScroll: true });
  }, [step]);
  const escape = useEffectEvent(close);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") escape();
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, []);
  useEffect(() => {
    if (!quiet) return;
    const timer = setTimeout(() => setQuiet(false), QUIET_MS);
    return () => clearTimeout(timer);
  }, [quiet]);

  const ask = async (again: boolean) => {
    if (busy) return;
    setBusy(true);
    const answer = await send(email.trim());
    setBusy(false);
    if (answer) {
      haptic("error");
      setProblem(answer);
      setSentAgain(false);
      setQuiet(again && answer.startsWith("Too many"));
      return;
    }
    haptic("success");
    setProblem("");
    setSentAgain(again);
    setStep("sent");
  };

  return createPortal(
    <div
      ref={trap}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      className="auth-overlay fixed inset-0 z-50 overflow-y-auto bg-background text-foreground outline-none"
    >
      <span aria-hidden="true" className="page-light" />
      <div className="ds-auth-shell relative bg-transparent!">
        <div
          className="ds-auth-page"
          style={keyboard > 0 ? { paddingBottom: keyboard } : undefined}
        >
          <BackButton
            label="Sign in"
            onClick={close}
            className="self-start text-h3 font-bold"
          />
          {step === "ask" ? (
            <form
              className="flex flex-1 flex-col"
              onSubmit={(e) => {
                e.preventDefault();
                // A form in a portal still tells the form it was drawn from.
                e.stopPropagation();
                void ask(false);
              }}
            >
              <h1 id={titleId} className="mt-6 text-h1 font-extrabold">
                Reset your password
              </h1>
              <p className="mt-2 text-base text-pretty text-muted-foreground">
                Enter your email and we’ll send a link to set a new one.
              </p>
              <div className="relative mt-6">
                <label htmlFor="reset-email" className="sr-only">
                  Email address
                </label>
                <Mail
                  className="absolute left-4 top-1/2 size-[20px] -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  id="reset-email"
                  ref={field}
                  type="email"
                  placeholder="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                  enterKeyHint="send"
                  aria-describedby={problem ? problemId : undefined}
                  aria-invalid={problem ? true : undefined}
                  className="ds-input py-3 pr-4 pl-12"
                />
              </div>
              {problem && (
                <p
                  id={problemId}
                  role="alert"
                  className="mt-3 text-sm font-medium text-destructive-strong"
                >
                  {problem}
                </p>
              )}
              <div className="mt-auto pt-6">
                <Button type="submit" size="lg" fullWidth loading={busy}>
                  Send reset link
                </Button>
              </div>
            </form>
          ) : (
            <>
              <div className={cn("reset-mark mt-6", LIT_PAGE_INK)}>
                <MailCheck
                  className="size-[84px]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              </div>
              <h1
                id={titleId}
                ref={heading}
                tabIndex={-1}
                className="mt-6 outline-none text-center text-h1 font-extrabold text-balance"
              >
                Check your inbox
              </h1>
              <p className="mx-auto mt-2 max-w-[20.5rem] text-center text-base text-pretty text-muted-foreground">
                If an account exists for this address, a reset link is on its
                way.
              </p>
              <Card
                tone="flat"
                padded={false}
                className="mt-6 flex min-h-[56px] flex-wrap items-center gap-x-3 px-4 py-1.5"
              >
                <Mail className="size-[20px] shrink-0" aria-hidden="true" />
                <p className="min-w-[min(100%,8rem)] flex-1 text-base font-semibold [overflow-wrap:anywhere]">
                  {email.trim()}
                </p>
                <button
                  type="button"
                  aria-label="Edit email address"
                  onClick={() => {
                    haptic("light");
                    setProblem("");
                    setSentAgain(false);
                    setStep("ask");
                  }}
                  className={cn(
                    "-mr-3 ml-auto inline-flex min-h-[44px] items-center rounded-full px-3 text-base font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                    LIT_PAGE_INK
                  )}
                >
                  Edit
                </button>
              </Card>
              <SettingsGroup className="mt-3">
                <SettingsRow
                  icon={Inbox}
                  tone="lifting"
                  label="Check your spam folder"
                  description="The message can take a few minutes."
                />
                <SettingsRow
                  icon={RefreshCw}
                  tone={problem ? "waiting" : "lifting"}
                  label={sentAgain ? "Sent again" : "Need another link?"}
                  description={
                    <span
                      role="status"
                      className={cn(problem && "text-warning-strong")}
                    >
                      {problem ||
                        (busy
                          ? "Sending…"
                          : sentAgain
                            ? "Use the newest message."
                            : "Tap to send it again.")}
                    </span>
                  }
                  disabled={busy}
                  /* Too many: the row is only its answer for a while. */
                  onClick={quiet ? undefined : () => void ask(true)}
                />
              </SettingsGroup>
              <p className="mt-4 text-center text-sm text-muted-foreground">
                You can close this screen while you wait.
              </p>
              <div className="mt-auto pt-6">
                <Button size="lg" fullWidth onClick={close}>
                  Back to sign in
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
