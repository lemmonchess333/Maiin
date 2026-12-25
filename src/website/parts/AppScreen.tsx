import "./AppScreen.css";
import type { CSSProperties } from "react";
import { clsx } from "clsx";

/**
 * A screen of the app as it runs, captured from the capture rig on the
 * repo's demo account (the website’s design, "App screens"): never a
 * real person's data. Rounded as a phone's screen is, with no drawn phone
 * around it.
 */
export default function AppScreen({
  src,
  alt,
  width,
  height,
  priority = false,
  from,
  shape = "4 / 5",
  className,
}: {
  src: string;
  /** What the screen shows, for someone who cannot see it: with `from`,
   *  only the part that is drawn. */
  alt: string;
  width: number;
  height: number;
  /** In a page's hero, where it is the first picture to load. */ priority?: boolean;
  /** Shows a part of the screen: how far down it the part starts, as a
   *  share of its height, in a box of `shape`. */
  from?: number;
  shape?: string;
  className?: string;
}) {
  return (
    <figure
      className={clsx("app-screen", className)}
      data-part={from === undefined ? undefined : ""}
      style={
        from === undefined
          ? undefined
          : ({
              "--shape": shape,
              "--up": `${(from * -100).toFixed(2)}%`,
            } as CSSProperties)
      }
    >
      <img
        src={src}
        alt={alt}
        width={width}
        height={height}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
      />
    </figure>
  );
}
