import { useEffect, useId, useRef, useState } from "react";
import Avatar from "@/components/Avatar";
import { Button } from "@/components/ui/Button";
import { haptic } from "@/lib/haptic";
import type { GoalSpaceMember } from "@/features/goalSpace/goalSpaceTypes";
import CircleSheetRow from "./CircleSheetRow";

/**
 * The owner's way to take someone out of their Circle: a row of the sheet's
 * upkeep that opens who is in it, then says what a removal does before it
 * happens. In place, as Rename and Leave are: a dialog over the sheet would
 * sit outside its focus trap.
 */
export default function CircleRemoveMember({
  members,
  active,
  onRemove,
}: {
  /** Everyone who can be removed: the owner is not among them. */
  members: GoalSpaceMember[];
  /** An ended Circle has no invite code to change. */
  active: boolean;
  /** Resolves to whether they were removed. */
  onRemove: (member: GoalSpaceMember) => Promise<boolean>;
}) {
  const [step, setStep] = useState<"closed" | "choosing" | GoalSpaceMember>(
    "closed"
  );
  const [removing, setRemoving] = useState(false);
  /* The button that was pressed goes with its step. Focus follows to the
     next one, or VoiceOver starts again from the top of the sheet. */
  const placeRef = useRef<HTMLElement | null>(null);
  const takePlace = (el: HTMLElement | null) => {
    placeRef.current = el;
  };
  const headingId = useId();
  const shownRef = useRef(step);
  useEffect(() => {
    if (shownRef.current === step) return;
    shownRef.current = step;
    placeRef.current?.focus();
  }, [step]);

  if (members.length === 0) return null;
  if (step === "closed") {
    return (
      <CircleSheetRow
        ref={takePlace}
        className="row-divider [--row-end:0px]"
        onClick={() => {
          haptic("light");
          setStep("choosing");
        }}
      >
        Remove someone
      </CircleSheetRow>
    );
  }
  if (step === "choosing") {
    return (
      <div
        className="row-divider py-3 [--row-end:0px]"
        role="group"
        aria-labelledby={headingId}
      >
        <h3 ref={takePlace} id={headingId} tabIndex={-1} className="sr-only">
          Remove someone
        </h3>
        <ul>
          {members.map((m) => (
            <li
              key={m.uid}
              className="flex min-h-[52px] flex-wrap items-center gap-x-[12px] gap-y-1 py-1"
            >
              <Avatar
                photoURL={m.photoURL}
                displayName={m.displayName}
                size="md"
              />
              <span
                dir="auto"
                className="min-w-0 flex-1 basis-[7em] text-sm font-semibold break-words text-foreground"
              >
                {m.displayName}
              </span>
              <Button
                variant="secondary"
                size="sm"
                className="min-h-[44px]"
                aria-label={`Remove ${m.displayName}`}
                onClick={() => {
                  haptic("light");
                  setStep(m);
                }}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex justify-end">
          <Button variant="ghost" size="md" onClick={() => setStep("closed")}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div
      className="row-divider space-y-2 py-3 [--row-end:0px]"
      role="group"
      aria-label={`Remove ${step.displayName}`}
    >
      <h3
        ref={takePlace}
        tabIndex={-1}
        className="text-sm break-words text-foreground"
      >
        Remove <span dir="auto">{step.displayName}</span> from the circle?
      </h3>
      <p className="text-xs text-muted-foreground">
        They lose access to its members, check-ins and meet-ups.
        {active &&
          " The invite code changes, so the old one won’t let them back in."}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="ghost"
          size="md"
          disabled={removing}
          onClick={() => setStep("choosing")}
        >
          Cancel
        </Button>
        <Button
          variant="destructive"
          size="md"
          loading={removing}
          onClick={async () => {
            haptic("warning");
            setRemoving(true);
            const removed = await onRemove(step);
            setRemoving(false);
            if (removed) setStep("closed");
          }}
        >
          Remove
        </Button>
      </div>
    </div>
  );
}
