import { useState } from "react";
import { Link } from "react-router-dom";
import { Bookmark } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { postTitle } from "@/lib/postTitle";
import { postPhotosOf } from "@/lib/postPhotos";
import VisiblePost from "./VisiblePost";

export default function SavedActivitiesSheet({
  ids,
  blocked,
  hidden,
  onClose,
  remove,
}: {
  ids: string[];
  blocked: Set<string>;
  hidden: Set<string>;
  onClose: () => void;
  remove: (id: string) => void;
}) {
  const [limit, setLimit] = useState(8);
  return (
    <BottomSheet
      title="Saved posts"
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <div className="min-h-0 overflow-y-auto px-4 pb-5">
        <p className="mb-3 text-sm text-muted-foreground">
          {ids.length
            ? "Saved on this device. You’ll only see posts you can still open."
            : "Tap the bookmark on a post to keep it here."}
        </p>
        {ids.slice(0, limit).map((id) =>
          hidden.has(id) ? null : (
            <VisiblePost
              key={id}
              id={id}
              unavailable={
                <Button variant="ghost" onClick={() => remove(id)}>
                  Remove unavailable post
                </Button>
              }
            >
              {(item) => {
                if (
                  blocked.has(item.authorId) ||
                  item.activity?.visibility === "private"
                )
                  return null;
                const photo = postPhotosOf(item.activity?.photos)[0]?.url;
                const title =
                  postTitle(item.activity) ||
                  item.summary ||
                  (item.type === "run" ? "Run" : "Workout");
                return (
                  <div className="flex items-center gap-2 border-b border-border py-2">
                    <Link
                      className="flex min-h-11 min-w-0 flex-1 items-center gap-3"
                      to={`/activity/${encodeURIComponent(id)}`}
                      onClick={onClose}
                    >
                      {photo && (
                        <img
                          key={photo}
                          src={photo}
                          alt=""
                          onError={(e) => (e.currentTarget.hidden = true)}
                          className="size-14 rounded-xl object-cover"
                        />
                      )}
                      <span className="min-w-0 break-words text-sm font-semibold">
                        {title}
                        <span className="block font-normal text-muted-foreground">
                          {item.authorName}
                        </span>
                      </span>
                    </Link>
                    <IconButton
                      aria-label={`Remove ${title} from saved posts`}
                      icon={<Bookmark fill="currentColor" className="size-5" />}
                      onClick={() => remove(id)}
                    />
                  </div>
                );
              }}
            </VisiblePost>
          )
        )}
        {ids.length > limit && (
          <Button variant="ghost" onClick={() => setLimit((n) => n + 8)}>
            Show more
          </Button>
        )}
      </div>
    </BottomSheet>
  );
}
