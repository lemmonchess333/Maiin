import { MARK_BAR, MARK_STEM, MARK_VIEWBOX } from "@/lib/brandMark";

/** The mark (`BrandMark`), by its height alone. The app's component merges
 *  class names, which is 9 kB of script on every page of the website. */
export default function SiteMark({ height }: { height: number }) {
  return (
    <svg
      viewBox={MARK_VIEWBOX}
      height={height}
      aria-hidden="true"
      focusable="false"
      data-brand-mark=""
      className="w-auto shrink-0 text-lifting"
      style={{ height }}
    >
      <path d={MARK_BAR} fill="currentColor" />
      <path d={MARK_STEM} fill="currentColor" />
    </svg>
  );
}
