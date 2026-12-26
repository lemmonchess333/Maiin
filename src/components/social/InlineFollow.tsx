import { useState } from "react";
import { UserCheck, UserPlus } from "lucide-react";
import { useFollowState } from "@/hooks/useFollowState";
import { useRestrictedStatus } from "@/hooks/useRestrictedStatus";
import { useUid } from "@/lib/auth";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import { track as trackSocialEvent } from "@/lib/socialAnalytics";
import { PRESS_BUTTON } from "@/components/ui/buttonClasses";
import { cn } from "@/lib/utils";

/**
 * Follow, beside a post's author: following someone from what they did,
 * rather than only from People search or their profile.
 *
 * Shown only once it is known the viewer doesn't follow them (or hasn't
 * asked to), so it never flashes onto someone they already follow. Once
 * tapped it says "Following", or "Requested" for someone who approves each
 * follower, and stays put; undoing either lives on the profile, away from a
 * stray tap in a scrolling feed.
 *
 * On a card narrower than 20.5em (a phone under 360px at normal text
 * size, or most phones at large text) it is an icon. The word took a
 * third of the author row there, and the name beside it read "Aleksan…"
 * with its time on two lines; the name is what the row is for. The
 * width is the card's: ActivityCard is the query container.
 *
 * Not shown to a restricted account (S4e), which cannot follow anyone: a
 * notice beside every post would be noise, and the profile's Follow says
 * why.
 */
export default function InlineFollow({
  targetUid,
  targetName,
}: {
  targetUid: string;
  targetName: string;
}) {
  const { following, requested, busy, toggle } = useFollowState(targetUid);
  const { isRestricted } = useRestrictedStatus(useUid() ?? undefined);
  const [followedHere, setFollowedHere] = useState(false);

  if (followedHere && (following || requested)) {
    return (
      <span className="shrink-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-2 text-sm font-medium text-muted-foreground">
        <UserCheck
          className="hidden size-5 @max-[20.5em]:block"
          aria-hidden="true"
        />
        <span className="@max-[20.5em]:sr-only">
          {requested ? "Requested" : "Following"}
        </span>
      </span>
    );
  }
  if (following !== false || requested || isRestricted) return null;

  return (
    <button
      type="button"
      disabled={busy}
      aria-label={`Follow ${targetName || "this person"}`}
      onClick={async () => {
        haptic("medium");
        setFollowedHere(true);
        if (await toggle(true)) {
          trackSocialEvent("social_follow", { followSource: "post" });
        } else {
          setFollowedHere(false);
          haptic("error");
          toast.error("Couldn’t follow. Try again.");
        }
      }}
      className={cn(
        "shrink-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-2 text-sm font-semibold text-foreground hover:text-foreground/80 disabled:opacity-50",
        PRESS_BUTTON
      )}
    >
      <UserPlus
        className="hidden size-5 @max-[20.5em]:block"
        aria-hidden="true"
      />
      <span className="@max-[20.5em]:hidden">Follow</span>
    </button>
  );
}
