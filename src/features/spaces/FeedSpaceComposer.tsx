/**
 * Writing a post from the Feed's Spaces. It opens on the Space whose card
 * was tapped and can go to any other the writer is in. Draw it only while
 * writing: the writer's sessions are read for as long as it is there.
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { isAccount } from "@/lib/accountCall";
import { MAX_SPACES_IN_FEED } from "./useCommunitiesFeed";
import { useRecentSessions } from "./useRecentSessions";
import SpacePostComposer from "./SpacePostComposer";

export default function FeedSpaceComposer({
  uid,
  ids,
  from,
  onClose,
  onRefresh,
}: {
  uid: string;
  /** The Spaces the writer is in, the ones with a card on the Feed first. */
  ids: string[];
  /** The Space whose card was tapped. */
  from: string;
  onClose: () => void;
  onRefresh: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const sessions = useRecentSessions();
  const [chosen, setChosen] = useState(from);
  const spaceId = ids.includes(chosen) ? chosen : "";
  return (
    <SpacePostComposer
      open
      spaceId={spaceId}
      destinations={ids}
      onChooseSpace={setChosen}
      sessions={sessions}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onPosted={() => {
        if (!isAccount(uid)) return;
        if (ids.indexOf(spaceId) >= MAX_SPACES_IN_FEED) {
          navigate(`/space/${encodeURIComponent(spaceId)}?view=posts`);
        } else void onRefresh();
      }}
    />
  );
}
