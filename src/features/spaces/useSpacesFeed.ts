/**
 * Everything the Feed's Spaces source draws: the Spaces the viewer is in
 * and could join, their posts, and who trained in each today.
 *
 * It stays with the Feed rather than with what it draws, so a look at
 * another source and back reads nothing again. Nothing is read until the
 * source is on screen and the viewer's blocks and hidden posts are known.
 */
import { useCallback, useMemo } from "react";
import { useUid } from "@/lib/auth";
import { ALL_RACE_FILTERS } from "./raceBrowse";
import { MAX_SPACES_IN_FEED, useCommunitiesFeed } from "./useCommunitiesFeed";
import { useSpacesDirectory } from "./useSpacesDirectory";
import { useSpacesToday } from "./useSpacesToday";

export type SpacesFeedState = ReturnType<typeof useSpacesFeed>;

export function useSpacesFeed({
  active,
  listsReady,
  blocked,
  hidden,
}: {
  /** The source is on screen. */
  active: boolean;
  /** The blocks and the hidden posts have been read. */
  listsReady: boolean;
  blocked: Set<string>;
  hidden: Set<string>;
}) {
  const uid = useUid();
  /* Every race, so one joined abroad counts; no member counts, which
     nothing here shows. */
  const {
    entries,
    ready,
    failed: directoryFailed,
    refresh: refreshDirectory,
  } = useSpacesDirectory(true, ALL_RACE_FILTERS, {
    skipCounts: true,
    enabled: active,
  });
  const joinedIds = useMemo(
    () => entries.filter((e) => e.joined).map((e) => e.def.id),
    [entries]
  );
  const cardIds = useMemo(
    () => joinedIds.slice(0, MAX_SPACES_IN_FEED),
    [joinedIds]
  );
  /* The races are Together's to browse, by country and distance. */
  const toJoin = useMemo(
    () => entries.filter((e) => !e.joined && e.def.kind !== "race"),
    [entries]
  );

  const reading = active && listsReady && ready;
  const stream = useCommunitiesFeed(reading, joinedIds);
  const { items } = stream;
  const {
    today,
    loaded: todayLoaded,
    refresh: refreshToday,
  } = useSpacesToday(reading, cardIds, { blocked, hidden });

  const posts = useMemo(
    () =>
      listsReady && ready
        ? items.filter(
            (item) =>
              joinedIds.includes(item.spaceId) &&
              (item.post.authorId === uid || !blocked.has(item.post.authorId))
          )
        : [],
    [listsReady, ready, items, joinedIds, uid, blocked]
  );

  const failed =
    listsReady &&
    ready &&
    (directoryFailed || (stream.error && posts.length === 0));
  /* The cards come whole: a line about today landing later would push the
     post under it down. */
  const loading =
    !failed && !(listsReady && ready && stream.loaded && todayLoaded);

  const { refresh: refreshPosts } = stream;
  const refresh = useCallback(async () => {
    /* With the joined Spaces unread there is nothing to read posts for, so
       those are asked for first and their posts follow. */
    if (directoryFailed) refreshDirectory();
    else await Promise.all([refreshPosts(), refreshToday()]);
  }, [directoryFailed, refreshDirectory, refreshPosts, refreshToday]);

  return {
    loading,
    failed,
    joinedCount: joinedIds.length,
    cardIds,
    toJoin,
    posts,
    unread: stream.unread,
    more: stream.more,
    readCount: stream.readCount,
    today,
    refresh,
    refreshPosts,
    edit: stream.edit,
    remove: stream.remove,
  };
}
