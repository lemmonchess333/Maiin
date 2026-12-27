/**
 * Post a SAVED workout to the feed, from `/workout/:id`.
 *
 * Distinct from `ShareComposerSheet`, deliberately. That one is the finish
 * screen's sheet: driven by the `shareComposer` singleton, and carrying a
 * "Make this my default" box that answers "what should happen to sessions
 * from now on?". This one answers "post THIS one", is opened by an
 * explicit tap on a record that already exists, and never touches the
 * default. Routing this through `compose()` would offer to rewrite the
 * user's default as a side effect of sharing one old workout.
 *
 * The post is built by `liftPost`, as the finish screens' are, so a post
 * made here says the same as one made at the finish, with the exercise
 * rows the feed card draws and "Save as routine" copies. It built its own
 * before, with no summary on its rows, and the card that drew it broke.
 * A circuit (Circ1) is posted by `circuitPost`, as its finish posts it.
 */
import { useRef, useState } from "react";
import { Users, Globe } from "lucide-react";

import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/Button";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import { logger } from "@/lib/logger";
import { recordSharedActivity } from "@/lib/sessionDelete";
import { postActivity } from "@/lib/socialApi";
import { CAPTION_MAX } from "@/lib/activityPost";
import { useWordFilter } from "@/hooks/useWordFilter";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useEmailVerificationGate } from "@/hooks/useEmailVerificationGate";
import type { Workout } from "@/hooks/useWorkouts";
import { liftPost, liftPostPreview, type LiftForPost } from "@/lib/liftPost";
import { circuitPost, circuitPostPreview } from "@/lib/circuitPost";
import { workoutCircuit } from "@/features/circuit/savedCircuit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { joinFacts } from "@/utils/formatters";
import VerifyEmailNotice from "@/components/social/VerifyEmailNotice";
import RestrictedNotice from "@/components/social/RestrictedNotice";
import { useRestrictedStatus } from "@/hooks/useRestrictedStatus";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  uid: string;
  workout: Workout;
  /** Display name for the post — the page already derives it from `notes`. */
  title: string;
  /** Called with the new activity id so the page can flip to its
   *  "Shared to your feed" state without a refetch. */
  onShared: (activityId: string) => void;
}

export default function WorkoutFeedShareSheet({
  open,
  onOpenChange,
  uid,
  workout,
  title,
  onShared,
}: Props) {
  const { user, profile } = useAuth();
  const { isOnline } = useOnlineStatus();
  const gate = useEmailVerificationGate(user);
  // A restricted account cannot share to the feed (S4e).
  const { isRestricted } = useRestrictedStatus(user?.uid);
  const held = gate.needsVerification || isRestricted;
  const [caption, setCaption] = useState("");
  const liftUnit = useLiftUnit();
  const [posting, setPosting] = useState(false);
  const postingRef = useRef(false);

  // The word filter loads as the sheet opens; posting waits for it.
  const wordFilter = useWordFilter(open);
  const captionIsProfane = !!wordFilter?.containsProfanity(caption);
  const unchecked = !wordFilter;
  const lift: LiftForPost = {
    title,
    exercises: workout.exercises ?? [],
    durationMinutes: workout.durationMinutes ?? 0,
  };
  const circuit = workoutCircuit(workout);
  const forCircuit = circuit ? { title, circuit } : null;
  const preview = forCircuit
    ? circuitPostPreview(forCircuit)
    : liftPostPreview(lift, liftUnit);

  const share = async (visibility: "followers" | "public") => {
    // Held while the email is unverified or the account is restricted —
    // the rules refuse the write.
    if (held) return;
    if (captionIsProfane || posting || postingRef.current || unchecked) {
      if (captionIsProfane) haptic("error");
      return;
    }
    postingRef.current = true;
    haptic("light");
    setPosting(true);
    try {
      const author = {
        uid,
        displayName: profile?.displayName,
        photoURL: profile?.photoURL,
      };
      const decision = { visibility, caption };
      const activityId = await postActivity(
        forCircuit
          ? circuitPost(author, forCircuit, decision)
          : liftPost(author, lift, decision)
      );

      // Best-effort dedupe marker. If this write fails the post still
      // stands — the only cost is that this page keeps offering the button,
      // which is strictly better than losing the post to a failed marker.
      await recordSharedActivity(
        uid,
        { kind: "workout", id: workout.id },
        activityId
      );

      onShared(activityId);
      onOpenChange(false);
      setCaption("");
      toast.success("Shared to your feed");
    } catch (err) {
      logger.error("[WorkoutDetail] feed share failed:", err);
      toast.error("Couldn’t share that workout. Try again.");
    } finally {
      postingRef.current = false;
      setPosting(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!posting) onOpenChange(next);
      }}
      dismissible={!posting}
      title="Share to your feed"
    >
      <div className="px-4 pb-5 pt-3 space-y-4">
        <div className="rounded-xl bg-muted px-3.5 py-3">
          <p className="text-sm font-semibold text-foreground truncate">
            {title}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {joinFacts(preview.meta)}
          </p>
        </div>

        <div className="relative">
          <textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value.slice(0, CAPTION_MAX))}
            placeholder="Add a note about this session…"
            rows={2}
            aria-label="Add a note (optional)"
            aria-invalid={captionIsProfane}
            className="ds-input resize-none text-sm"
          />
          {caption.length > 0 && (
            <span className="absolute bottom-2 right-3 text-caption font-mono text-muted-foreground">
              {caption.length}/{CAPTION_MAX}
            </span>
          )}
        </div>
        {captionIsProfane && (
          <p
            role="alert"
            className="text-xs text-destructive-strong font-medium px-1"
          >
            Remove objectionable language before sharing.
          </p>
        )}

        {isRestricted ? (
          <RestrictedNotice />
        ) : (
          gate.needsVerification && (
            <VerifyEmailNotice onRecheck={gate.recheck} />
          )
        )}

        <div className="space-y-2">
          <Button
            fullWidth
            loading={posting}
            disabled={captionIsProfane || !isOnline || held || unchecked}
            onClick={() => share("followers")}
            leftIcon={<Users className="size-4 shrink-0" aria-hidden="true" />}
          >
            Share to followers
          </Button>
          <Button
            fullWidth
            variant="secondary"
            loading={posting}
            disabled={captionIsProfane || !isOnline || held || unchecked}
            onClick={() => share("public")}
            leftIcon={<Globe className="size-4 shrink-0" aria-hidden="true" />}
          >
            Make public
          </Button>
        </div>

        {!isOnline && (
          // Unlike the post-save composer there is no queue behind this —
          // the workout is already saved and this page will still be here
          // later, so deferring is honest and losing nothing.
          <p className="text-micro text-muted-foreground text-center">
            You’re offline. Come back to this workout when you’re connected.
          </p>
        )}
      </div>
    </BottomSheet>
  );
}
