import { useUid } from "../../lib/auth";
import { useFollowState, type FollowState } from "@/hooks/useFollowState";
import { useRestrictedStatus } from "@/hooks/useRestrictedStatus";
import { showRestrictedToast } from "@/lib/accountRestriction";
import { toast } from "@/lib/toast";
import { haptic } from "../../lib/haptic";
import { Spinner } from "@/components/ui/Spinner";
import { cn } from "@/lib/utils";
import { PRESS_BUTTON } from "@/components/ui/buttonClasses";

interface FollowButtonProps {
  targetUid: string;
  /**
   * Fired after the follow state has settled server-side, with where it
   * now stands and where it stood. Parents react — Suggested People
   * dropping someone once followed or asked, a profile's follower count.
   */
  onFollowChange?: (now: FollowState, before: FollowState) => void;
  /**
   * S4e-restricted-user gate: when true, the button visibly renders
   * but tap is suppressed (haptic + state machine skipped). Find tab
   * passes this when useRestrictedStatus reports the current user is
   * restricted. Distinct from showSpinner-disabled (which means a
   * write is in-flight) — restricted users get the muted styling
   * permanently, not a transient busy state.
   */
  disabled?: boolean;
  /** Width override. The fixed width suits a list row; a profile's
   *  action row stretches it (`flex-1`). */
  className?: string;
}

/**
 * Follow/Unfollow toggle with optimistic UI. On click we flip the
 * state immediately for snappiness, then reconcile against the
 * server response; if the write fails we revert. Fixed width keeps
 * the button from jittering across Follow / Following / loading
 * states, and the loading state uses a spinner instead of a literal
 * "..." string.
 */
export default function FollowButton({
  targetUid,
  onFollowChange,
  disabled,
  className,
}: FollowButtonProps) {
  const uid = useUid();
  /* Shared with every other control that shows this person (a post's
     Follow link, the People to follow row): a follow from any of them
     shows here at once. Read again each time a profile or list opens. */
  const {
    following: known,
    requested,
    settled,
    busy,
    toggle,
  } = useFollowState(targetUid, { readAgain: true });
  // A failed check reads as not following, as it always has here.
  const following = known ?? false;
  /* Following, or asked to (Polish2: an account approves each follower
     unless it turns that off). Either way a tap undoes it. */
  const engaged = following || requested;
  /* A restricted account can unfollow but not follow (S4e). The button
     stays tappable so the tap can say why; every Follow control, the
     profile page's included, goes through here. */
  const { isRestricted } = useRestrictedStatus(uid ?? undefined);
  const refused = isRestricted && !engaged;

  const handleToggle = async () => {
    if (!uid || busy || disabled) return;
    if (refused) {
      haptic("error");
      showRestrictedToast();
      return;
    }
    const before: FollowState = following
      ? "following"
      : requested
        ? "requested"
        : "not-following";
    // Tactile confirmation on the commit — follow is stronger haptic
    // (meaningful new relationship), unfollow is lighter (undo action).
    haptic(engaged ? "light" : "medium");
    // Undoing flips the shared state at once and is put back if the write
    // fails; a follow waits to hear whether it became a request.
    const now = await toggle(!engaged);
    if (now) {
      onFollowChange?.(now, before);
    } else {
      // The write failed and the button is back where it was; say so, as
      // the post's Follow link (InlineFollow) does.
      haptic("error");
      toast.error(
        before === "following"
          ? "Couldn’t unfollow. Try again."
          : before === "requested"
            ? "Couldn’t cancel the request. Try again."
            : "Couldn’t follow. Try again."
      );
    }
  };

  if (!uid || uid === targetUid) return null;

  const showSpinner = !settled || busy;

  return (
    <button
      type="button"
      onClick={handleToggle}
      disabled={showSpinner || disabled}
      aria-disabled={refused || undefined}
      aria-label={
        disabled
          ? "Following is unavailable because your account is restricted"
          : following
            ? "Unfollow user"
            : requested
              ? "Cancel follow request"
              : "Follow user"
      }
      aria-busy={showSpinner}
      data-engaged={engaged || undefined}
      className={cn(
        "inline-flex items-center justify-center h-11 w-24 rounded-xl text-xs font-medium",
        PRESS_BUTTON,
        disabled || refused
          ? /* Cannot be pressed: the plain plate every other button turns to. */
            "bg-foreground/8 text-muted-foreground active:scale-100"
          : engaged || !settled
            ? /* Quiet while it is read too: a page that opens on a solid
                 Follow and turns to Following looks like something was
                 undone. */
              "bg-muted text-foreground border border-transparent dark:border-border dark:text-muted-foreground"
            : /* Neutral (DS4 call 1): Follow is a generic action, and
                 purple means lifting and the brand. */
              "bg-foreground text-background",
        className
      )}
    >
      {showSpinner ? (
        // The button sets the foreground colour (the page's own ink on
        // the neutral fill, muted-foreground once followed), and the
        // Spinner takes it: "current" before, "muted" after.
        <Spinner
          size="xs"
          variant={engaged || !settled ? "muted" : "current"}
          label={
            following ? "Unfollowing" : requested ? "Cancelling" : "Following"
          }
        />
      ) : following ? (
        "Following"
      ) : requested ? (
        "Requested"
      ) : (
        "Follow"
      )}
    </button>
  );
}
