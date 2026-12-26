import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import BlockAwareAvatar from "@/components/social/BlockAwareAvatar";
import { Button } from "@/components/ui/Button";
import { haptic } from "@/lib/haptic";
import { inboxTime } from "@/lib/inboxLine";
import type { FollowRequest } from "@/lib/socialApi";
import { cn } from "@/lib/utils";

/** Long enough to read "Follows you now". */
const SAVED_MS = 1200;
/** An answer sent for longer than this has a spinner; a quicker one goes
 *  straight from the button to the tick. */
const SLOW_MS = 500;

/**
 * Someone waiting for an answer, at the top of the inbox: a person, not a
 * line of news. Accept turns into a soft green tick once the answer has been
 * saved, never before, with the one haptic; it says "Follows you now" and
 * then asks to be taken away. An answer that was not saved says so here and
 * keeps both buttons.
 */
export default function FollowRequestCard({
  request,
  fromInvite,
  onAnswer,
  onDone,
  onOpen,
}: {
  request: FollowRequest;
  /** They joined from this person's invite (Soc15 call 4). */
  fromInvite: boolean;
  /** Sends the answer, and says whether it was saved. */
  onAnswer: (accept: boolean) => Promise<boolean>;
  /** The card has said its piece. */
  onDone: () => void;
  onOpen: () => void;
}) {
  const [state, setState] = useState<
    "waiting" | "accepting" | "declining" | "failed" | "accepted"
  >("waiting");
  const { displayName: name } = request;
  const accepted = state === "accepted";
  const busy = state === "accepting" || state === "declining";
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [busy]);

  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    if (!accepted) return;
    const timer = setTimeout(() => done.current(), SAVED_MS);
    return () => clearTimeout(timer);
  }, [accepted]);

  const answer = async (accept: boolean) => {
    if (busy || accepted) return;
    if (!accept) haptic("light");
    setState(accept ? "accepting" : "declining");
    if (await onAnswer(accept)) {
      if (accept) {
        haptic("success");
        setState("accepted");
      } else onDone();
    } else {
      haptic("error");
      setState("failed");
    }
  };

  return (
    <div className="p-[14px]">
      <button
        type="button"
        onClick={onOpen}
        className="-m-[6px] flex w-[calc(100%+12px)] items-center gap-[14px] rounded-xl p-[6px] text-left transition-colors active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      >
        <BlockAwareAvatar
          uid={request.uid}
          photoURL={request.photoURL}
          displayName={name}
          size="lg"
          className="size-[44px]"
        />
        <span className="min-w-0 flex-1">
          <span className="block text-base font-bold leading-snug text-foreground break-words">
            {name}
          </span>
          <span
            className={cn(
              "block text-sm",
              accepted
                ? "font-medium text-success-strong"
                : "text-muted-foreground"
            )}
          >
            {accepted
              ? "Follows you now"
              : `${fromInvite ? "Joined from your invite and wants" : "Wants"} to follow you${
                  request.requestedAt
                    ? `\u00a0· ${inboxTime(request.requestedAt)}`
                    : ""
                }`}
          </span>
        </span>
      </button>
      <p role="status" className="sr-only">
        {accepted && `${name} follows you now`}
      </p>
      <div className="relative mt-3">
        <div
          inert={accepted}
          className={cn(
            "flex flex-wrap gap-[10px] motion-safe:transition-opacity motion-safe:duration-200 [&>*]:min-h-[48px] [&>*]:min-w-fit [&>*]:flex-1",
            accepted && "opacity-0"
          )}
        >
          <Button
            aria-label={`Accept ${name}`}
            loading={slow && state === "accepting"}
            onClick={() => void answer(true)}
          >
            Accept
          </Button>
          <Button
            variant="secondary"
            aria-label={`Decline ${name}`}
            loading={slow && state === "declining"}
            onClick={() => void answer(false)}
          >
            Decline
          </Button>
        </div>
        {accepted && (
          <span
            data-testid="request-saved"
            className="answer-saved absolute inset-y-0 left-0 flex w-full items-center justify-center rounded-full bg-success/12 text-success-strong"
          >
            <Check
              aria-hidden="true"
              className="tick-in size-[24px]"
              strokeWidth={3}
            />
          </span>
        )}
      </div>
      {state === "failed" && (
        <p
          role="alert"
          className="mt-2 text-center text-sm font-medium text-warning-strong"
        >
          That didn’t save. Try again.
        </p>
      )}
    </div>
  );
}
