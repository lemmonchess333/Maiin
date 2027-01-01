/**
 * The Circle a finished session counted in, for the finish screens' card:
 * the first live one with someone else in it, its week with the session in
 * it, and one cheer to send.
 *
 * Undefined while it is read, null when there is none to show (no Circle,
 * one with nobody else in it, one the person's days are switched off in, or
 * a read that failed). One list read for everyone who finishes; the rest
 * only for someone in a Circle.
 */
import { useState } from "react";
import { useBlockedUsers } from "@/hooks/useBlockedUsers";
import { useRestrictedStatus } from "@/hooks/useRestrictedStatus";
import { useWordFilter } from "@/hooks/useWordFilter";
import { toast } from "@/lib/toast";
import { cheerOffer, circleWeekView, type CircleWeekView } from "./circleWeek";
import { circleTitle } from "./circleTitle";
import { useCircleDetails } from "./useCircleDetails";
import { useGoalSpaces } from "./useGoalSpaces";
import { useOwnCircleWeek } from "./useOwnCircleWeek";

export interface FinishedCircle {
  title: string;
  view: CircleWeekView;
  /** Whom to cheer and in what words; null with nobody to cheer. */
  offer: ReturnType<typeof cheerOffer>;
  /** The offer has been taken up. */
  sent: boolean;
  send: () => void;
}

export function useFinishedCircle(
  uid: string | undefined
): FinishedCircle | null | undefined {
  const { loading, circles, loadDetail, refreshWeeks, cheer } =
    useGoalSpaces(uid);
  const { blocked, ready } = useBlockedUsers();
  const { isRestricted } = useRestrictedStatus(uid);
  const wordFilter = useWordFilter();
  const circle =
    circles.find((c) => c.space.active && c.space.memberCount > 1) ?? null;
  const { read, today } = useCircleDetails({
    uid: uid ?? "",
    eager: circle ? [circle.space.id] : [],
    loadDetail,
    refreshWeeks,
  });
  const ownWeek = useOwnCircleWeek({ uid: circle ? uid : undefined, today });
  const [sentOffer, setSentOffer] = useState<FinishedCircle["offer"]>(null);

  if (!uid) return null;
  if (loading) return undefined;
  if (!circle) return null;
  const held = read(circle.space.id);
  if (!held || !ready || !wordFilter) return undefined;
  if (!held.detail) return null;
  // Their days are off in it, so this session is not in its count.
  if (held.detail.members.some((m) => m.uid === uid && m.sharesWeek === false))
    return null;
  const view = circleWeekView({
    members: held.detail.members.filter((m) => !blocked.has(m.uid)),
    events: held.detail.events,
    viewerUid: uid,
    ownWeek,
    today,
  });
  if (view.planned === 0 || view.rows.length < 2) return null;
  const offer = sentOffer ?? (isRestricted ? null : cheerOffer(view));
  return {
    title: circleTitle(circle.space, wordFilter),
    view,
    offer,
    sent: sentOffer !== null,
    send: () => {
      if (!offer || sentOffer) return;
      setSentOffer(offer);
      void cheer(circle.space.id, offer.to).then((cheered) => {
        if (cheered?.length) return;
        setSentOffer(null);
        toast.error("Couldn’t send it. Try again.");
      });
    },
  };
}
