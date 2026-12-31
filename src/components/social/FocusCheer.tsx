import { useRef, useState } from "react";
import { CheerMark } from "./ReactionMark";
import { Button } from "@/components/ui/Button";

/** A weekly check-in owns its pending state. Other rows stay independent. */
export function FocusCheer({
  name,
  cheered,
  onCheer,
}: {
  name: string;
  cheered: boolean;
  /** null means the existing account restriction notice already explains why. */
  onCheer: () => Promise<boolean | null>;
}) {
  const sending = useRef(false);
  const [status, setStatus] = useState<"idle" | "sending" | "failed" | "sent">(
    "idle"
  );
  const done = cheered || status === "sent";
  const failed = !done && status === "failed";

  async function send() {
    if (sending.current || done) return;
    sending.current = true;
    setStatus("sending");
    try {
      const result = await onCheer();
      setStatus(result === null ? "idle" : result ? "sent" : "failed");
    } catch {
      setStatus("failed");
    } finally {
      sending.current = false;
    }
  }

  return (
    <div className="flex max-w-full flex-col items-end gap-1">
      <Button
        variant={done ? "ghost" : "secondary"}
        size="sm"
        className="focus-cheer min-h-[44px] min-w-[min(100%,max(108px,7.8em))] gap-1.5 rounded-full px-2.5"
        data-confirmed={done || undefined}
        disabled={done || status === "sending"}
        aria-busy={status === "sending"}
        aria-label={done ? `Cheered ${name}` : `Cheer on ${name}`}
        onClick={() => void send()}
      >
        <CheerMark
          done={done}
          active={status === "sending" || status === "sent"}
        />
        <span aria-live="polite">{done ? "Cheered" : "Cheer on"}</span>
      </Button>
      {failed && (
        <p role="alert" className="text-xs text-destructive-strong">
          Couldn’t send. Tap Cheer on to retry.
        </p>
      )}
    </div>
  );
}
