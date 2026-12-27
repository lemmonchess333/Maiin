import { useEffect, useMemo, useState } from "react";
import type { NotificationItem } from "@/hooks/useNotifications";
import { useUid } from "@/lib/auth";
import {
  hasInboxDetail,
  inboxDetail,
  inboxPhoto,
  type InboxDetail,
} from "@/lib/inboxDetails";
import { isFromPerson } from "@/lib/inboxLine";

/**
 * What each row of the inbox is about and the face beside it, read once the
 * inbox is open. `about(n)` is undefined until that row's own read answers,
 * so the row can hold the place; one with nothing to read is `{}` at once.
 */
export function useInboxDetails(items: readonly NotificationItem[]) {
  const reader = useUid();
  const [details, setDetails] = useState<Record<string, InboxDetail>>({});
  const [photos, setPhotos] = useState<Record<string, string | undefined>>({});

  /* By what is asked for, not by the array: a list made again with the same
     rows asks nothing again. */
  const wanted = items.filter(hasInboxDetail);
  const wantedKey = wanted.map((n) => n.id).join();
  const people = [
    ...new Set(items.filter(isFromPerson).map((n) => n.fromUserId)),
  ];
  const peopleKey = people.join();

  useEffect(() => {
    if (!reader || !wantedKey) return;
    let live = true;
    void Promise.all(
      wanted.map(async (n) => [n.id, await inboxDetail(reader, n)] as const)
    ).then((all) => {
      if (live) setDetails((was) => ({ ...was, ...Object.fromEntries(all) }));
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `wantedKey` stands for `wanted`
  }, [reader, wantedKey]);

  useEffect(() => {
    if (!reader || !peopleKey) return;
    let live = true;
    void Promise.all(
      people.map(async (uid) => [uid, await inboxPhoto(reader, uid)] as const)
    ).then((all) => {
      if (live) setPhotos((was) => ({ ...was, ...Object.fromEntries(all) }));
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `peopleKey` stands for `people`
  }, [reader, peopleKey]);

  return useMemo(
    () => ({
      about: (n: NotificationItem): InboxDetail | undefined =>
        hasInboxDetail(n) ? details[n.id] : {},
      photo: (uid: string) => photos[uid],
    }),
    [details, photos]
  );
}
