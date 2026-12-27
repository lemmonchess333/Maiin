import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { readString } from "@/lib/localStore";
import { socialPreferenceKey } from "@/lib/socialPreferenceKeys";
import { createdAtMs } from "@/lib/activityFeedItem";
import type { FeedItem } from "@/lib/activityFeedTypes";
import ActivityCard from "../ActivityCard";

function instant(value: unknown) {
  return typeof value === "string" ? Date.parse(value) : createdAtMs(value);
}

/** The boundary belongs to the visit. Store IDs only, and always render
 * the latest readable documents, even while newer posts wait above. */
export default function FeedVisit({
  uid,
  following,
  items,
  opening,
  canFollow,
  saved,
  toggle,
  onShare,
}: {
  uid?: string | null;
  following: boolean;
  items: FeedItem[];
  opening: boolean;
  canFollow: boolean;
  saved: string[];
  toggle: (id: string) => void;
  onShare: (item: FeedItem) => void;
}) {
  const [cutoff] = useState(() => {
    const seen =
      uid &&
      readString(
        socialPreferenceKey(
          uid,
          following ? "feed-following-last-viewed" : "feed-explore-last-viewed"
        )
      );
    return seen && seen !== "0" ? Date.parse(seen) : 0;
  });
  const [anchor, setAnchor] = useState<string>();
  const index = items.findIndex((item) => item.id === anchor);
  if (opening) {
    if (anchor !== undefined) setAnchor(undefined);
  } else if (index < 0 && items[0]?.id !== anchor) setAnchor(items[0]?.id);
  const visible = index > 0 ? items.slice(index) : items;
  const isNew = (post: FeedItem) =>
    cutoff > 0 && instant(post.createdAt) > cutoff;
  const boundary = visible.findIndex((post) => !isNew(post));
  return (
    <div className="mt-3 space-y-3">
      {index > 0 && (
        <div className="sticky top-2 z-10 flex justify-center">
          <Button
            onClick={(event) => {
              event.currentTarget.parentElement?.parentElement?.scrollIntoView?.(
                { block: "start" }
              );
              setAnchor(items[0].id);
            }}
          >
            Show new posts
          </Button>
        </div>
      )}
      {visible.map((item, i) => (
        <div key={item.id} className="ds-cv-feed-item">
          {boundary > 0 && i === boundary && (
            <div
              role="separator"
              className="mb-3 flex items-center gap-3 text-xs text-muted-foreground"
            >
              <span className="h-px flex-1 bg-border" />
              Last visit
              <span className="h-px flex-1 bg-border" />
            </div>
          )}
          <ActivityCard
            feedItem={item}
            fresh={isNew(item)}
            bookmarked={saved.includes(item.activityId)}
            onBookmark={uid ? () => toggle(item.activityId) : undefined}
            onShare={item.authorId === uid ? onShare : undefined}
            followAuthor={canFollow}
          />
        </div>
      ))}
    </div>
  );
}
