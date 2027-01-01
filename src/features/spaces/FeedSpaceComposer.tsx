import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Camera } from "lucide-react";
import { LiftIcon } from "@/components/icons/TroposIcons";
import Avatar from "@/components/Avatar";
import IconButton from "@/components/ui/IconButton";
import { PRESS_BUTTON } from "@/components/ui/buttonClasses";
import { useAuth } from "@/lib/auth";
import { isAccount } from "@/lib/accountCall";
import { cn } from "@/lib/utils";
import { MAX_SPACES_IN_FEED } from "./useCommunitiesFeed";
import { useRecentSessions } from "./useRecentSessions";
import SpacePostComposer from "./SpacePostComposer";

type Start = "words" | "session" | File;

interface Props {
  ids: string[];
  onRefresh: () => Promise<void>;
}

/** Mount the session readers only while writing. The feed knows membership,
 * but its bounded list may not include the Space the writer chooses. */
function Draft({
  ids,
  onRefresh,
  start,
  onClose,
  uid,
}: Props & {
  start: Start;
  onClose: () => void;
  uid: string;
}) {
  const navigate = useNavigate();
  const sessions = useRecentSessions();
  const [chosen, setChosen] = useState(ids.length === 1 ? ids[0] : "");
  const spaceId = ids.includes(chosen) ? chosen : "";
  return (
    <SpacePostComposer
      open
      spaceId={spaceId}
      destinations={ids}
      onChooseSpace={setChosen}
      initialPhoto={typeof start === "string" ? undefined : start}
      showSessions={start === "session"}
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

export default function FeedSpaceComposer({ ids, onRefresh }: Props) {
  const { user, profile } = useAuth();
  const [start, setStart] = useState<Start | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  if (!user) return null;
  return (
    <div className="flex items-center border-b border-border/50 pb-3">
      <button
        type="button"
        onClick={() => setStart("words")}
        className={cn(
          "flex min-h-[44px] min-w-0 flex-1 items-center gap-[12px] rounded-xl text-left text-body text-muted-foreground",
          PRESS_BUTTON
        )}
      >
        <span aria-hidden="true">
          <Avatar
            displayName={profile?.displayName}
            photoURL={profile?.photoURL}
          />
        </span>
        Write a post…
      </button>
      <IconButton
        aria-label="Write a post with a session"
        icon={<LiftIcon className="size-5" />}
        onClick={() => setStart("session")}
      />
      <IconButton
        aria-label="Write a post with a photo"
        icon={<Camera className="size-5" />}
        onClick={() => picker.current?.click()}
      />
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) setStart(file);
          event.currentTarget.value = "";
        }}
      />
      {start && (
        <Draft
          ids={ids}
          start={start}
          uid={user.uid}
          onClose={() => setStart(null)}
          onRefresh={onRefresh}
        />
      )}
    </div>
  );
}
