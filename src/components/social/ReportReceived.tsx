/**
 * ReportReceived — what a person reads once their report is in: that it
 * arrived, when it is looked at, that the other person is not told who sent
 * it, and what may come of it. One line of help for some reasons
 * (src/lib/reportHelp.ts).
 *
 * "Within 24 hours" is the promise in the Terms (TermsOfService.tsx); the
 * two change together.
 *
 * No frame of its own, as ReportForm has none: a comment sheet shows it in
 * place of the form, and ReportReceivedDialog puts it in a dialog.
 */
import { useEffect, useRef } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { reportHelp } from "@/lib/reportHelp";
import type { ReportReceipt } from "@/lib/reportReceipt";

interface Props {
  receipt: ReportReceipt;
  onClose: () => void;
  headingId?: string;
}

export default function ReportReceived({ receipt, onClose, headingId }: Props) {
  const { targetType, category, subReason, alsoDone } = receipt;
  const help = reportHelp(category, subReason);
  // The button that sent it has gone, and focus would go with it.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-start gap-2">
        <Check
          className="mt-1 size-4 shrink-0 text-foreground"
          aria-hidden="true"
        />
        <h3
          ref={heading}
          id={headingId}
          tabIndex={-1}
          className="min-w-0 text-base font-semibold text-foreground focus:outline-none"
        >
          Thanks. We got your report.
        </h3>
      </div>
      <p className="text-foreground">
        We’ll look at it within 24 hours.{" "}
        {targetType === "segment" ? "Whoever made it" : "They"} won’t be told it
        was you.
      </p>
      <p className="text-muted-foreground">
        {targetType === "user"
          ? "If it breaks our rules, we can remove their photo and name or restrict their account."
          : "If it breaks our rules, we take it down and can restrict the account behind it."}
      </p>
      {alsoDone && <p className="text-muted-foreground">{alsoDone}</p>}
      {help && (
        <div className="space-y-1 rounded-xl bg-muted/40 p-3 text-muted-foreground">
          <p className="break-words">{help.text}</p>
          {help.link && (
            <a
              href={help.link.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center break-words rounded-md font-medium text-foreground underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {help.link.label}
            </a>
          )}
        </div>
      )}
      <Button onClick={onClose} variant="secondary" fullWidth>
        Done
      </Button>
    </div>
  );
}
