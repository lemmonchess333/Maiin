import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import SpacePostCard from "@/features/spaces/SpacePostCard";
import SpaceCommentSheet from "@/features/spaces/SpaceCommentSheet";
import { useSpacePostLikes } from "@/features/spaces/useSpacePostLikes";
import type { SpacePostDoc } from "@/features/spaces/spaceTypes";

/** A joined-Space post with the same props and comments as its detail page. */
export default function SpaceFeedPost({
  spaceId,
  spaceName,
  postId,
  post,
  uid,
  onRemoved,
}: {
  spaceId: string;
  spaceName: string;
  postId: string;
  post: SpacePostDoc;
  uid: string | null;
  onRemoved: () => void;
}) {
  const postIds = useMemo(() => [postId], [postId]);
  const likes = useSpacePostLikes(spaceId, postIds);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentDelta, setCommentDelta] = useState(0);
  const spacePath = `/space/${encodeURIComponent(spaceId)}`;
  const postPath = `${spacePath}/post/${encodeURIComponent(postId)}`;

  return (
    <div>
      <SpacePostCard
        spaceId={spaceId}
        postId={postId}
        post={post}
        onRemoved={onRemoved}
        spaceContext={
          <span className="text-sm text-muted-foreground min-w-0 break-words">
            in{" "}
            <Link
              to={spacePath}
              className="relative font-medium text-foreground hover:underline before:absolute before:inset-x-0 before:-inset-y-[12px] before:content-['']"
            >
              {spaceName}
            </Link>
          </span>
        }
        openPost={
          <Link
            to={postPath}
            className="ml-auto inline-flex min-h-[44px] items-center gap-1 text-sm hover:text-foreground hover:underline"
            aria-label={`Open post in ${spaceName}`}
          >
            Open post <ChevronRight className="size-4" aria-hidden />
          </Link>
        }
        liked={likes.liked.has(postId)}
        likeDelta={likes.deltas[postId] ?? 0}
        onToggleLike={uid ? () => likes.toggle(postId) : undefined}
        commentDelta={commentDelta}
        onOpenComments={uid ? () => setCommentsOpen(true) : undefined}
      />
      {uid && commentsOpen && (
        <SpaceCommentSheet
          spaceId={spaceId}
          postId={postId}
          postAuthorId={post.authorId}
          open
          onOpenChange={(open) => {
            if (!open) setCommentsOpen(false);
          }}
          commentCount={(post.commentCount ?? 0) + commentDelta}
          onCountChange={(delta) => setCommentDelta((n) => n + delta)}
        />
      )}
    </div>
  );
}
