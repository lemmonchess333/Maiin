import { useState } from "react";
import { Check, Copy } from "lucide-react";

/** A paragraph to quote, and a button that copies it. */
export default function CopyText({
  label,
  text,
}: {
  label: string;
  text: readonly string[];
}) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text.join("\n\n"));
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  };
  return (
    <div className="press-quote">
      <h3 className="site-h3">{label}</h3>
      {text.map((para) => (
        <p key={para}>{para}</p>
      ))}
      <button
        type="button"
        onClick={() => void copy()}
        className="site-button site-button--quiet site-button--small"
      >
        {copied === "yes" ? (
          <Check className="size-5" aria-hidden="true" />
        ) : (
          <Copy className="size-5" aria-hidden="true" />
        )}
        Copy
        <span className="sr-only"> the {label.toLowerCase()} paragraph</span>
      </button>
      <span role="status" className="text-muted-foreground">
        {copied === "yes" && "Copied"}
        {copied === "no" && "Couldn’t copy. Select the text instead."}
      </span>
    </div>
  );
}
