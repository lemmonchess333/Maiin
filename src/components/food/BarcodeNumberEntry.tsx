import { useEffect, useId, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { haptic } from "@/lib/haptic";
import {
  TYPED_BARCODE_PROBLEM_COPY,
  readTypedBarcode,
  type TypedBarcodeProblem,
} from "@/lib/barcodeNumber";

type Props = {
  /** A number that passed the check, in the form a scan reads it. */
  onLookUp: (code: string) => void;
  onCancel: () => void;
};

/**
 * Type the number: the box for a barcode's digits when the camera cannot
 * read the code. On the web camera's Barcode mode; Apple's scanner screen
 * asks the same in its own box (TroposBarcodeScannerPlugin.swift), with
 * the same words and the same check (`barcodeNumber.ts`).
 */
export default function BarcodeNumberEntry({ onLookUp, onCancel }: Props) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<TypedBarcodeProblem | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const messageId = useId();

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const read = readTypedBarcode(text);
    if (!read.ok) {
      haptic("error");
      setProblem(read.problem);
      inputRef.current?.focus();
      return;
    }
    haptic("success");
    onLookUp(read.code);
  };

  return (
    <div
      data-testid="barcode-number-entry"
      className="absolute inset-0 z-40 flex overflow-y-auto overscroll-contain bg-black/60 px-[16px] pt-[max(24px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))]"
    >
      {/* m-auto, not items-center: a box taller than the screen (large
        text on a small phone) scrolls from its top instead of losing its
        title and Look up off the edges. Margins and padding in px, so
        large text grows the words, not the space around them. */}
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
        noValidate
        onSubmit={submit}
        className="m-auto w-full max-w-[340px] rounded-3xl border border-white/10 bg-stage-raised p-[20px] text-stage-foreground"
      >
        <h2 id={titleId} className="text-lg font-semibold">
          Type the barcode number
        </h2>
        <p
          id={messageId}
          role={problem ? "alert" : undefined}
          className="mt-1 text-sm text-stage-foreground/75"
        >
          {problem
            ? TYPED_BARCODE_PROBLEM_COPY[problem]
            : "The digits under the barcode."}
        </p>
        <input
          ref={inputRef}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          enterKeyHint="search"
          aria-label="Barcode number"
          aria-describedby={messageId}
          aria-invalid={problem ? true : undefined}
          placeholder="Barcode number"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setProblem(null);
          }}
          className="mt-4 h-12 w-full rounded-xl border border-white/15 bg-black/40 px-4 font-figure text-lg tabular-nums tracking-wide text-white placeholder:text-white/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        />
        <div className="mt-5 flex flex-wrap gap-2">
          <Button
            type="button"
            variant="ghost"
            onClick={onCancel}
            className="min-h-11 flex-1 bg-white/10 text-white hover:bg-white/15 focus-visible:ring-white focus-visible:ring-offset-black"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="nutrition"
            className="min-h-11 flex-1 focus-visible:ring-white focus-visible:ring-offset-black"
          >
            Look up
          </Button>
        </div>
      </form>
    </div>
  );
}
