/**
 * The Feed's Spaces: a card for each Space the viewer is in, the Spaces
 * they could join, then the rest of what those Spaces' members posted.
 * What it draws is read in `useSpacesFeed`.
 */
import { useMemo, useState } from "react";
import { Skeleton } from "@/components/LoadingSkeleton";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import SectionHeading from "@/components/ui/SectionHeading";
import SpacePostComposer from "@/features/spaces/SpacePostComposer";
import { SpaceTile, SpaceTileRow } from "@/features/spaces/SpaceTiles";
import { spaceDef } from "@/features/spaces/spaceDefs";
import { splitSpacePosts } from "@/features/spaces/splitSpacePosts";
import { useRecentSessions } from "@/features/spaces/useRecentSessions";
import type { SpacesFeedState } from "@/features/spaces/useSpacesFeed";
import SpaceFeedCard from "./SpaceFeedCard";
import SpaceFeedPost from "./SpaceFeedPost";

/** The composer with the viewer's own sessions to attach, which are read
 *  only once someone writes. */
function Composer({
  spaceId,
  open,
  onOpenChange,
  onPosted,
}: {
  spaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPosted: () => void;
}) {
  const sessions = useRecentSessions();
  return (
    <SpacePostComposer
      spaceId={spaceId}
      open={open}
      onOpenChange={onOpenChange}
      onPosted={onPosted}
      sessions={sessions}
    />
  );
}

/** A Space's card before it is read: its photo, its newest post, its two
 *  ways on. */
function CardSkeleton({ stagger }: { stagger: number }) {
  return (
    <div className="overflow-hidden rounded-2xl bg-card surface-flat">
      <Skeleton
        className="h-[max(124px,7.5em)] rounded-none"
        stagger={stagger}
      />
      <div className="space-y-3 px-[16px] pt-[12px] pb-[16px]">
        <div className="flex items-center gap-[10px]">
          <Skeleton className="size-10 rounded-full" stagger={stagger + 1} />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-24" stagger={stagger + 1} />
            <Skeleton className="h-2.5 w-14" stagger={stagger + 1} />
          </div>
        </div>
        <Skeleton className="h-4 w-4/5" stagger={stagger + 2} />
        <div className="flex items-end justify-between gap-3">
          <div className="flex-1 space-y-2">
            <Skeleton className="h-8 w-28" stagger={stagger + 2} />
            <Skeleton className="h-3 w-24" stagger={stagger + 2} />
          </div>
          <Skeleton
            className="h-[88px] w-[88px] shrink-0 rounded-xl"
            stagger={stagger + 2}
          />
        </div>
        <Skeleton className="h-5 w-20" stagger={stagger + 3} />
      </div>
      <div className="mx-[16px] flex items-center justify-around border-t border-border/40 py-[4px]">
        {[0, 1].map((i) => (
          <div key={i} className="flex min-h-[44px] items-center">
            <Skeleton className="h-4 w-24" stagger={stagger + 3} />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function SpacesFeed({
  uid,
  spaces,
  openTogether,
}: {
  uid: string | null;
  spaces: SpacesFeedState;
  openTogether: () => void;
}) {
  const { cardIds, joinedCount, posts, toJoin } = spaces;
  const [composer, setComposer] = useState<{
    spaceId: string;
    open: boolean;
  } | null>(null);
  const { order, newest, rest } = useMemo(
    () => splitSpacePosts(posts, cardIds, uid),
    [posts, cardIds, uid]
  );
  const browse = (
    <Button
      variant="ghost"
      onClick={openTogether}
      className="px-0 link-standalone hover:bg-transparent hover:text-foreground/80"
    >
      Browse all
    </Button>
  );

  return (
    <>
      <p className="mt-2 mb-3 text-small text-muted-foreground">
        Open groups for what you train for. See who’s training, share a session
        or ask a question.
      </p>
      {spaces.failed ? (
        <ErrorState
          title="Couldn’t load posts from your Spaces"
          description="Check your connection and try again."
          retry={{ label: "Retry", onClick: () => void spaces.refresh() }}
        />
      ) : spaces.loading ? (
        <div
          className="space-y-3"
          aria-live="polite"
          aria-label="Loading posts from your Spaces"
        >
          <CardSkeleton stagger={0} />
          <CardSkeleton stagger={1} />
        </div>
      ) : joinedCount === 0 ? (
        <section aria-label="Join a Space" className="space-y-2">
          <SectionHeading action={browse}>Join a Space</SectionHeading>
          <div
            role="list"
            aria-label="Spaces to join"
            className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,9em),1fr))] gap-3"
          >
            {toJoin.map((entry) => (
              <div role="listitem" key={entry.def.id} className="contents">
                <SpaceTile entry={entry} size="grid" />
              </div>
            ))}
          </div>
        </section>
      ) : (
        <div className="space-y-6">
          <div className="space-y-3">
            {joinedCount > cardIds.length && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/50 px-3.5 py-2">
                <p className="text-xs text-muted-foreground">
                  Showing {cardIds.length} of your {joinedCount} Spaces.
                </p>
                <Button variant="ghost" onClick={openTogether}>
                  Browse all
                </Button>
              </div>
            )}
            {order.map((id) => {
              const def = spaceDef(id);
              return (
                def && (
                  <SpaceFeedCard
                    key={id}
                    def={def}
                    uid={uid}
                    today={spaces.today[id]}
                    newest={newest.get(id)}
                    spaces={spaces}
                    onWrite={() => setComposer({ spaceId: id, open: true })}
                  />
                )
              );
            })}
          </div>

          {toJoin.length > 0 && (
            <section aria-label="Join another" className="space-y-2">
              <SectionHeading action={browse}>Join another</SectionHeading>
              <SpaceTileRow
                label="Spaces to join"
                entries={toJoin}
                size="small"
                hideLabel
              />
            </section>
          )}

          {rest.length > 0 && (
            <section aria-label="More from your Spaces" className="space-y-3">
              <SectionHeading>More from your Spaces</SectionHeading>
              {rest.map(({ spaceId, postId, post }) => {
                const def = spaceDef(spaceId);
                return (
                  def && (
                    <div
                      key={`${uid ?? "signed-out"}:${spaceId}/${postId}`}
                      className="ds-cv-feed-item"
                    >
                      <SpaceFeedPost
                        spaceId={spaceId}
                        spaceName={def.name}
                        postId={postId}
                        post={post}
                        uid={uid}
                        readCount={spaces.readCount}
                        onRemoved={() => spaces.remove(spaceId, postId)}
                        onEdited={(now) => spaces.edit(spaceId, postId, now)}
                        onStale={() => void spaces.refreshPosts()}
                      />
                    </div>
                  )
                );
              })}
            </section>
          )}
        </div>
      )}
      {composer && (
        <Composer
          key={composer.spaceId}
          spaceId={composer.spaceId}
          open={composer.open}
          onOpenChange={(open) => setComposer({ ...composer, open })}
          onPosted={() => void spaces.refreshPosts()}
        />
      )}
    </>
  );
}
