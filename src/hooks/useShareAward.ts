import { useEffect, useRef, useState } from "react";
import { generateShareImage, shareImageFile } from "@/lib/shareCardGenerator";
import { toast } from "@/lib/toast";

/**
 * Shares an `AwardShareCard`. Draw the card with `cardRef` while `sharing`
 * is true: it is only on the page for the moment its picture is taken, so
 * the reveal behind it says each thing once.
 */
export function useShareAward(title: string) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    if (!sharing) return;
    let gone = false;
    (async () => {
      const card = cardRef.current;
      const file = card
        ? await generateShareImage(card, {
            format: "square",
            background: "brand",
          })
        : null;
      if (gone) return;
      if (!file) {
        toast.error("Couldn’t create the share image. Try again.");
      } else {
        const outcome = await shareImageFile(file, `${title} on Tropos`);
        if (outcome === "failed") toast.error("Couldn’t share. Try again.");
      }
      if (!gone) setSharing(false);
    })();
    return () => {
      gone = true;
    };
    // The title is the award's; it does not change while it is shared.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharing]);

  return { cardRef, sharing, share: () => setSharing(true) };
}
