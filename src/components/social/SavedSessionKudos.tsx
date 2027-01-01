import { useFinishedCircle } from "@/features/goalSpace/useFinishedCircle";
import { usePostCompletionKudos } from "@/hooks/usePostCompletionKudos";
import CircleFinishCard from "./CircleFinishCard";
import PostCompletionKudos from "./PostCompletionKudos";

/** One card about the people someone trains with, on both finish screens,
 *  the lift's and the run's: their Circle's week with this session in it,
 *  or the props prompt (App1 Q30) for someone in no Circle. Loaded only
 *  once the session is saved, keeping social detail out of the save path.
 *  Draws nothing, and so takes no room, until there is one to show:
 *  `className` places it only then. */
export default function SavedSessionKudos({
  uid,
  fromName,
  className,
}: {
  uid?: string;
  fromName?: string;
  className?: string;
}) {
  const circle = useFinishedCircle(uid);
  const kudos = usePostCompletionKudos({
    uid,
    fromName,
    enabled: circle === null,
  });
  if (circle)
    return (
      <div className={className}>
        <CircleFinishCard circle={circle} />
      </div>
    );
  if (!kudos.candidate) return null;
  return (
    <div className={className}>
      <PostCompletionKudos
        candidate={kudos.candidate}
        sending={kudos.sending}
        sent={kudos.sent}
        onSend={kudos.sendKudos}
        onDismiss={kudos.dismiss}
      />
    </div>
  );
}
