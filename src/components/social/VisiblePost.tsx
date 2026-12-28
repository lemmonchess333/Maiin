import { useEffect, useState, type ReactNode } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { activityToFeedItem } from "@/lib/activityFeedItem";
import type { FeedItem } from "@/lib/activityFeedTypes";

/** Never resurface an old photo from the feed cache. The server decides
 * access on every open. A revocation or withdrawal replaces the whole row. */
export default function VisiblePost({
  id,
  children,
  unavailable = null,
}: {
  id: string;
  children: (post: FeedItem) => ReactNode;
  unavailable?: ReactNode;
}) {
  const [result, setResult] = useState<{ id: string; item: FeedItem | null }>();
  useEffect(() => {
    if (!id || id.includes("/")) return;
    return onSnapshot(
      doc(db, "activities", id),
      { includeMetadataChanges: true },
      (snapshot) => {
        const data = snapshot.data();
        const readable =
          data &&
          !snapshot.metadata.fromCache &&
          !snapshot.metadata.hasPendingWrites;
        setResult({ id, item: readable ? activityToFeedItem(id, data) : null });
      },
      () => setResult({ id, item: null })
    );
  }, [id]);
  if (result?.id !== id) return null;
  return result.item ? children(result.item) : unavailable;
}
