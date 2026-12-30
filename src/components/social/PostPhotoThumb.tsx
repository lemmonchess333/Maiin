/** A post's first photo, small, beside its title in a list. Decorative: the
 *  title names the post. One that cannot be shown takes no room. */
import { useActivityMedia } from "@/hooks/useActivityMedia";

export default function PostPhotoThumb({ url }: { url: string }) {
  const { ref, src, failed, onError } = useActivityMedia(url);
  if (failed) return null;
  return (
    <span
      ref={ref}
      className="size-14 shrink-0 overflow-hidden rounded-xl bg-muted"
    >
      {src && (
        <img
          src={src}
          alt=""
          onError={onError}
          className="size-full object-cover"
        />
      )}
    </span>
  );
}
