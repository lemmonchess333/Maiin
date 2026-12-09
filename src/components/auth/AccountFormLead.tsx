import type { ReactNode } from "react";
import { AlertCircle, Mail } from "lucide-react";
import BootSteps from "@/components/BootSteps";
import { isNativePlatform } from "@/lib/platform";
import { cn } from "@/lib/utils";

/** What the sign-in form has to say, for its page to draw (`AccountForm`). */
export interface AccountFormMessage {
  kind: "error" | "notice";
  text: string;
  /** Each answer is drawn afresh, so a screen reader says it again. */
  answer: number;
  /** The next try is out: the message dims until it answers. */
  waiting: boolean;
}

/**
 * The line under a sign-in heading, and the form's message in its place.
 *
 * A box heading the form would push every way in and every field down
 * 62 px, under the thumb that had just tapped. So the message takes the
 * lead line's place: the two are laid over each other, the cell is as
 * tall as the taller, and the lead is kept, unseen, while a message
 * shows. A message as long as the lead or shorter moves nothing; a
 * longer one moves the form by its extra lines, not by a box.
 *
 * The two cross over 150 ms on the arriving curve, so the words change
 * rather than blink; the message comes in from a 2 px blur, so the two
 * lines read as one changing for that moment rather than as two laid
 * over each other. Each new answer fades in afresh, which shows a
 * second wrong password was heard (the same words would otherwise sit
 * there unchanged). `visibility` goes with the fade, so the lead is
 * hidden once it has gone and back at once when the message clears.
 * Under Reduce Motion the transitions are taken out (animations.css).
 *
 * The lead's type (its size and colour) is the caller's, on `className`;
 * the message keeps the size and takes its own colour. `onDark` is for a
 * lead on a photograph (Save your plan keeps the review's): the words stay
 * the photograph's white and only the mark is red.
 */
export default function AccountFormLead({
  lead,
  message,
  className,
  onDark = false,
}: {
  lead: ReactNode;
  message: AccountFormMessage | null;
  className?: string;
  onDark?: boolean;
}) {
  const isError = message?.kind === "error";
  return (
    <div className={cn("grid", className)} data-account-form-lead>
      <p
        className={cn(
          "[grid-area:1/1] transition-[opacity,visibility] duration-150",
          message && "invisible opacity-0"
        )}
        aria-hidden={message ? true : undefined}
      >
        {lead}
      </p>
      {message && (
        <div
          key={message.answer}
          id={isError ? "login-error" : undefined}
          role={isError ? "alert" : "status"}
          className={cn(
            "[grid-area:1/1] flex items-start gap-2 font-medium transition-[opacity,filter] duration-150 starting:opacity-0 starting:blur-[2px]",
            onDark
              ? "text-stage-foreground"
              : isError
                ? "text-destructive-strong"
                : "text-foreground",
            message.waiting && "opacity-60"
          )}
        >
          {isError ? (
            <AlertCircle
              className={cn(
                "size-[1.1em] shrink-0 mt-[0.2em]",
                onDark && "text-destructive"
              )}
              aria-hidden="true"
            />
          ) : (
            <Mail
              className={cn(
                "size-[1.1em] shrink-0 mt-[0.2em]",
                onDark ? "text-stage-foreground" : "text-primary"
              )}
              aria-hidden="true"
            />
          )}
          <div className="min-w-0">
            {/* The reset notice names the address typed, which has no
                place to break: a long one ran past the screen at large
                text. It breaks where it must, and only there. */}
            <span className="[overflow-wrap:anywhere]">{message.text}</span>
            {/* On the iPhone, what each sign-in step did and how long it
                took, for a failure nobody can inspect there (bootTrace.ts). */}
            {isError && isNativePlatform() && (
              <details
                className={cn(
                  "text-left text-xs font-normal",
                  onDark ? "text-stage-muted" : "text-muted-foreground"
                )}
              >
                <summary className="cursor-pointer">Details</summary>
                <div className="mt-2">
                  <BootSteps onDark={onDark} />
                </div>
              </details>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
