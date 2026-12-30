/**
 * One of a post's photos, filling the box it is put in (PostPhotoGrid,
 * PostPhotosSheet). The box is quiet until the photo is in, and says so
 * with an icon when it may not be seen or could not be read. The photo has
 * its name from the start, so a screen reader never meets an empty box.
 */
import { ImageOff } from "lucide-react";
import { useActivityMedia } from "@/hooks/useActivityMedia";
import type { PostPhoto } from "@/lib/postPhotos";

export default function PostPhotoImage({
  photo,
  alt,
}: {
  photo: PostPhoto;
  alt: string;
}) {
  const { ref, src, failed, onError } = useActivityMedia(photo.url);
  return (
    <span
      ref={ref}
      role={src ? undefined : "img"}
      aria-label={src ? undefined : alt}
      className="absolute inset-0 grid place-items-center"
    >
      {src ? (
        <img
          src={src}
          alt={alt}
          width={photo.w}
          height={photo.h}
          decoding="async"
          draggable={false}
          onError={onError}
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        failed && (
          <ImageOff
            aria-hidden="true"
            className="size-5 text-muted-foreground"
          />
        )
      )}
    </span>
  );
}
