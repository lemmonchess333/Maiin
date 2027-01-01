/**
 * One Space the viewer is in, as the Feed draws it: its photo and what it
 * is for, who trained today and its week, its newest post, then writing one
 * and opening the Space.
 */
import { Fragment, useId } from "react";
import { Link } from "react-router-dom";
import BlockAwareAvatar from "@/components/social/BlockAwareAvatar";
import { Button } from "@/components/ui/Button";
import PhotoCaption from "@/components/ui/PhotoCaption";
import { buttonClasses } from "@/components/ui/buttonClasses";
import { SpacePicture } from "@/features/spaces/SpaceTiles";
import type { SpaceDef } from "@/features/spaces/spaceDefs";
import { spaceColour } from "@/features/spaces/spaceLook";
import { spaceWeekLine } from "@/features/spaces/spaceWeek";
import {
  trainedToday,
  type TrainedToday,
} from "@/features/spaces/trainedToday";
import type { CommunityFeedItem } from "@/features/spaces/useCommunitiesFeed";
import type { SpacesFeedState } from "@/features/spaces/useSpacesFeed";
import type { SpaceToday } from "@/features/spaces/useSpacesToday";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { spaceEditorialImage } from "@/lib/editorialImages";
import { cn } from "@/lib/utils";
import SpaceFeedPost from "./SpaceFeedPost";

/** "Maya, Tom and 3 more trained today", each name kept whole whichever way
 *  its script runs. */
function TodayLine({ today }: { today: TrainedToday }) {
  const { names, rest, verb } = today;
  const said = [
    ...names,
    ...(rest === null ? [] : [rest === "others" ? rest : `${rest} more`]),
  ];
  return (
    <p className="text-sm font-semibold text-foreground break-words">
      {said.map((who, i) => (
        <Fragment key={i}>
          {i > 0 && (i === said.length - 1 ? " and " : ", ")}
          <bdi>{who}</bdi>
        </Fragment>
      ))}{" "}
      {verb} today
    </p>
  );
}

export default function SpaceFeedCard({
  def,
  uid,
  today,
  newest,
  spaces,
  onWrite,
}: {
  def: SpaceDef;
  uid: string | null;
  today: SpaceToday | undefined;
  newest: CommunityFeedItem | undefined;
  spaces: SpacesFeedState;
  onWrite: () => void;
}) {
  const nameId = useId();
  const unit = useDistanceUnit();
  const path = `/space/${encodeURIComponent(def.id)}`;
  const onPhoto = !!spaceEditorialImage(def.id);
  const who = today
    ? trainedToday(today.sessions, { viewerUid: uid, more: today.more })
    : null;
  const week = spaceWeekLine(today?.week ?? null, unit);

  return (
    /* Only the photo is cut to the card's corners: cut here, the post's own
       menu would lose its last row on a short card. */
    <section
      aria-labelledby={nameId}
      className="rounded-2xl bg-card surface-flat"
    >
      {/* "Open" below is the named way in, so this one is left out of the
          keyboard's order. */}
      <Link
        to={path}
        tabIndex={-1}
        className="relative flex min-h-[max(124px,7.5em)] flex-col justify-end overflow-hidden rounded-t-2xl active:brightness-[0.88] transition-[filter] duration-[120ms]"
        style={
          onPhoto ? undefined : { backgroundColor: spaceColour(def, 0.08) }
        }
      >
        <SpacePicture def={def} />
        {/* In the flow, so the photo grows with what it says. */}
        <PhotoCaption onPhoto={onPhoto} className="relative px-[16px]">
          <h2
            id={nameId}
            className={cn(
              "text-h3 font-bold break-words",
              onPhoto ? "text-white" : "text-foreground"
            )}
          >
            {def.name}
          </h2>
          <p
            className={cn(
              "mt-0.5 text-xs font-medium",
              onPhoto ? "text-white/85" : "text-muted-foreground"
            )}
          >
            {def.tagline}
          </p>
        </PhotoCaption>
      </Link>

      {(who || week) && (
        <div className="@container mx-[16px] border-b border-border/40 py-[12px]">
          <div className="flex items-center gap-[12px]">
            {who && (
              <span
                aria-hidden="true"
                className="flex shrink-0 -space-x-[8px] @max-[14em]:hidden"
              >
                {who.faces.map((p) => (
                  <BlockAwareAvatar
                    key={p.uid}
                    uid={p.uid}
                    photoURL={p.photoURL}
                    displayName={p.name}
                    size="sm"
                    className="ring-2 ring-card"
                  />
                ))}
              </span>
            )}
            <div className="min-w-0 flex-1">
              {who && <TodayLine today={who} />}
              {week && <p className="text-xs text-muted-foreground">{week}</p>}
            </div>
          </div>
        </div>
      )}

      {newest ? (
        <SpaceFeedPost
          key={newest.postId}
          spaceId={def.id}
          spaceName={def.name}
          postId={newest.postId}
          post={newest.post}
          uid={uid}
          readCount={spaces.readCount}
          inSpaceCard
          onRemoved={() => spaces.remove(def.id, newest.postId)}
          onEdited={(now) => spaces.edit(def.id, newest.postId, now)}
          onStale={() => void spaces.refreshPosts()}
        />
      ) : spaces.unread.includes(def.id) ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 pl-[16px] py-[8px]">
          <p className="text-sm text-muted-foreground">Couldn’t load posts.</p>
          <Button variant="ghost" onClick={() => void spaces.refreshPosts()}>
            Try again
          </Button>
        </div>
      ) : (
        <p className="px-[16px] py-[16px] text-sm text-muted-foreground">
          {spaces.more.includes(def.id)
            ? "No recent posts to show."
            : "No posts yet. Share a session or ask a question."}
        </p>
      )}

      <div className="mx-[16px] flex flex-wrap border-t border-border/40 py-[4px]">
        <Button
          variant="ghost"
          className="max-w-full flex-auto"
          aria-label={`Write a post in ${def.name}`}
          onClick={onWrite}
        >
          Write a post
        </Button>
        <Link
          to={path}
          className={buttonClasses({
            variant: "ghost",
            className: "max-w-full flex-auto text-center",
          })}
        >
          Open {def.name}
        </Link>
      </div>
    </section>
  );
}
