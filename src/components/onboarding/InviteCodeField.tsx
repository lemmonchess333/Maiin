/**
 * InviteCodeField — setup's optional "Invited by a friend?" (Soc15 call 4).
 *
 * Under Save your plan's form, or, signed in with no plan, at the foot of
 * the review. Closed unless a code is waiting: an
 * invite link opened on this device leaves its code (`pendingInvite.ts`),
 * and the field opens with it filled in. After installing the iPhone app,
 * the person can paste a code copied before installation. Nothing is sent
 * until the plan is made; then the code is
 * used: the friend follows this person, who follows them or asks to, by
 * the friend's Approve followers (Onboarding's finish, then
 * `redeemInviteAfterSetup`).
 *
 * Optional: leaving it empty changes nothing, and a code that cannot be one
 * says so here, before the person leaves setup.
 */
import { useId, useState } from "react";
import { normaliseInviteCode } from "@/lib/inviteCode";
import DisclosureSummary from "@/components/ui/DisclosureSummary";
import { NOT_A_CODE } from "@/lib/invites";

export default function InviteCodeField({
  value,
  onChange,
  deliveryRevision,
  disabled = false,
}: {
  value: string;
  onChange: (next: string) => void;
  deliveryRevision: number;
  disabled?: boolean;
}) {
  const inputId = useId();
  const noteId = useId();
  const errorId = useId();
  // Said once the person leaves the field, not at every letter typed.
  const [left, setLeft] = useState(false);
  // Open from the start when a code is waiting; after that the person opens
  // and closes it, and clearing the field does not snap it shut.
  const [open, setOpen] = useState(() => value.trim().length > 0);
  const [seenValue, setSeenValue] = useState(value);
  const [seenDelivery, setSeenDelivery] = useState(deliveryRevision);
  if (value !== seenValue || deliveryRevision !== seenDelivery) {
    setSeenValue(value);
    setSeenDelivery(deliveryRevision);
    if (value.trim()) setOpen(true);
  }
  const typed = value.trim();
  const invalid =
    left && typed.length > 0 && normaliseInviteCode(typed) === null;

  return (
    <details
      className="group rounded-2xl bg-card surface-flat px-4"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <DisclosureSummary className="text-base font-semibold">
        Invited by a friend?
      </DisclosureSummary>
      <div className="space-y-2 pb-4">
        <label htmlFor={inputId} className="block text-sm font-medium">
          Their invite code
        </label>
        <input
          id={inputId}
          className="ds-input w-full min-h-11 font-mono"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => setLeft(true)}
          placeholder="ABCD-2345"
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          maxLength={12}
          aria-invalid={invalid}
          aria-describedby={invalid ? `${noteId} ${errorId}` : noteId}
        />
        <p id={noteId} className="text-sm text-muted-foreground">
          They’ll follow you once your plan is made.
        </p>
        {invalid && (
          <p id={errorId} className="text-sm text-destructive-strong">
            {NOT_A_CODE}
          </p>
        )}
      </div>
    </details>
  );
}
