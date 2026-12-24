import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { sitePhoto, type SitePhotoName } from "@/website/photos";

/**
 * One of the site's photographs (`photos/`), cropped by the box it is
 * given: size it with `className`, and `focus` says which part to keep.
 *
 * `tint` lays the sport's colour, at 18%, over the picture's empty side
 * only (`tintSide`), never over a person. `alt=""` for a picture beside
 * words that already say it.
 */
export default function SportPhoto({
  name,
  alt,
  sizes,
  focus = "50% 30%",
  tint,
  tintSide = "right",
  priority = false,
  className,
}: {
  name: SitePhotoName;
  alt: string;
  /** How wide the picture is drawn, for the browser's choice of file. */
  sizes: string;
  focus?: string;
  tint?: "lift" | "run" | "food";
  /** The side with no one in it. */
  tintSide?: "left" | "right";
  /** In the first screen: fetched at once. */
  priority?: boolean;
  className?: string;
}) {
  const photo = sitePhoto(name);
  return (
    <span
      className={cn("site-photo", className)}
      data-tint={tint}
      style={
        {
          "--tint-from": tintSide === "right" ? "to right" : "to left",
        } as CSSProperties
      }
    >
      <img
        src={photo.src}
        srcSet={photo.srcSet}
        sizes={sizes}
        alt={alt}
        width={photo.width}
        height={Math.round(photo.width / photo.ratio)}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : undefined}
        decoding="async"
        draggable={false}
        style={{ objectPosition: focus }}
      />
    </span>
  );
}
