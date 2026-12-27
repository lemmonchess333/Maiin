import { useRef, useState } from "react";
import { Check, Megaphone } from "lucide-react";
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
        className="min-h-[44px] min-w-[108px] gap-1.5 rounded-full px-2.5"
        disabled={done || status === "sending"}
        aria-busy={status === "sending"}
        aria-label={done ? `Cheered ${name}` : `Cheer on ${name}`}
        onClick={() => void send()}
      >
        {done ? (
          <Check
            aria-hidden="true"
            className={
              status === "sent"
                ? "size-[19px] text-success-strong ds-props-pop"
                : "size-[19px] text-success-strong"
            }
          />
        ) : (
          <Megaphone
            aria-hidden="true"
            className={
              status === "sending"
                ? "size-[19px] text-lifting-strong ds-props-pop"
                : "size-[19px] text-lifting-strong"
            }
          />
        )}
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
