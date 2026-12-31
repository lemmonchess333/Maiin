import { useRef, useState } from "react";
import { doc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { updateDocGuarded } from "@/lib/firestoreWrite";
import { queueBehindWaitingSave } from "@/lib/offlineQueue";
import { settleWrite } from "@/lib/settleWrite";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import SectionLabel from "@/components/ui/SectionLabel";
import { toast } from "@/lib/toast";
import { logger } from "@/lib/logger";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import {
  RAN_ALL_OPTIONS,
  RAN_ALL_QUESTION,
} from "@/features/program/ranAllOfIt";
import type { RanAll } from "@/types/run";

export type RunRelativeEffort = "easier" | "matched" | "harder";

const EFFORT_OPTIONS: ReadonlyArray<{
  value: RunRelativeEffort;
  label: string;
}> = [
  { value: "easier", label: "Easier than expected" },
  { value: "matched", label: "About right" },
  { value: "harder", label: "Harder than expected" },
];

const RUN_NOTES_MAX = 500;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  uid: string;
  runId: string;
  initialNotes: string;
  initialEffort: RunRelativeEffort | null;
  /** The answer to "Did you run all of it?", null for none yet. Left out
   *  where it isn't asked (`asksRanAll`). */
  initialRanAll?: RanAll | null;
  onSaved: (next: {
    notes: string | null;
    relativeEffort: RunRelativeEffort | null;
    ranAll?: RanAll | null;
  }) => void;
}

/**
 * Lets a runner add or edit how a saved run felt and their notes after the
 * finish screen has closed. Saves to the run document, or behind the run's
 * own save while that is still waiting on this phone.
 */
export default function RunNotesSheet({
  open,
  onOpenChange,
  uid,
  runId,
  initialNotes,
  initialEffort,
  initialRanAll,
  onSaved,
}: Props) {
  const [notes, setNotes] = useState(initialNotes);
  const [effort, setEffort] = useState<RunRelativeEffort | null>(initialEffort);
  const asksIfRanAll = initialRanAll !== undefined;
  const [ranAll, setRanAll] = useState<RanAll | null>(initialRanAll ?? null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const trimmedNotes = notes.trim();
  const initialTrimmed = initialNotes.trim();
  const changed =
    trimmedNotes !== initialTrimmed ||
    effort !== initialEffort ||
    ranAll !== (initialRanAll ?? null);

  const save = async () => {
    if (saving || savingRef.current || !changed) return;
    savingRef.current = true;
    setSaving(true);
    haptic("light");
    try {
      const next = {
        notes: trimmedNotes.length > 0 ? trimmedNotes : null,
        relativeEffort: effort,
        ...(asksIfRanAll ? { ranAll } : {}),
      };
      const outcome = queueBehindWaitingSave(
        db,
        uid,
        `users/${uid}/runs`,
        runId,
        next
      )
        ? "queued"
        : await settleWrite(
            updateDocGuarded(doc(db, "users", uid, "runs", runId), next),
            { label: "RunNotesSheet.save" }
          );
      onSaved(next);
      toast.success(
        outcome === "queued"
          ? "Run notes saved on this phone"
          : "Run notes saved"
      );
      onOpenChange(false);
    } catch (err) {
      logger.error("RunNotesSheet save failed:", err);
      toast.error("Couldn’t save your notes. Try again.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={(value) => {
        if (!saving) onOpenChange(value);
      }}
      dismissible={!saving}
      title="Run reflection"
      description="Record how the run felt and any notes for next time."
    >
      <form
        className="px-4 pb-4 pt-3 space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {asksIfRanAll && (
          <div className="space-y-2">
            <SectionLabel>{RAN_ALL_QUESTION}</SectionLabel>
            <div className="flex flex-wrap gap-2">
              {RAN_ALL_OPTIONS.map((option) => {
                const selected = ranAll === option.value;
                return (
                  <Button
                    key={option.value}
                    type="button"
                    variant={selected ? "sport" : "secondary"}
                    size="md"
                    aria-pressed={selected}
                    className="max-w-full flex-1 whitespace-nowrap"
                    onClick={() => {
                      haptic("light");
                      setRanAll((prev) =>
                        prev === option.value ? null : option.value
                      );
                    }}
                  >
                    {option.label}
                  </Button>
                );
              })}
            </div>
          </div>
        )}

        <div className="space-y-2">
          <SectionLabel>How it felt</SectionLabel>
          <div className="flex flex-wrap gap-2">
            {EFFORT_OPTIONS.map((option) => {
              const selected = effort === option.value;
              return (
                <Button
                  key={option.value}
                  type="button"
                  variant={selected ? "sport" : "secondary"}
                  size="md"
                  aria-pressed={selected}
                  className={cn("flex-1 min-w-[7.5rem]")}
                  onClick={() => {
                    haptic("light");
                    setEffort((prev) =>
                      prev === option.value ? null : option.value
                    );
                  }}
                >
                  {option.label}
                </Button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <label htmlFor="run-notes-field" className="block">
            <SectionLabel as="span">Notes</SectionLabel>
          </label>
          <textarea
            id="run-notes-field"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={RUN_NOTES_MAX}
            rows={4}
            dir="auto"
            placeholder="Weather, route surface, how your legs felt…"
            className="ds-input min-h-[104px] py-2.5 text-sm resize-none"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            className="flex-1 min-h-[44px]"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="sport"
            className="flex-1 min-h-[44px]"
            disabled={!changed}
            loading={saving}
          >
            Save
          </Button>
        </div>
      </form>
    </BottomSheet>
  );
}
