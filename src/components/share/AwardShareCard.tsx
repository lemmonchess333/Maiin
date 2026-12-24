import type { ReactNode, Ref } from "react";
import { THEME } from "@/lib/theme";
import { MARK_BAR, MARK_STEM, MARK_VIEWBOX } from "@/lib/brandMark";

const TEXT_FACE = "'Barlow', ui-sans-serif, system-ui, sans-serif";
const SIDE = 1080;

/**
 * The square image a badge's or a league week's Share hands over: the
 * award itself, what it is called and what it was for, on the dark page
 * colour with the Tropos mark small in a corner, as a medal's is
 * (`MedalShareCard`).
 *
 * Inline-styled and drawn at its full 1080 px, offscreen, as every share
 * card is: html-to-image rasterises the node, and its clone does not
 * reliably resolve the app's classes or variables.
 */
export default function AwardShareCard({
  art,
  title,
  line,
  detail,
  ref,
}: {
  /** The award drawn about 460 px wide. */
  art: ReactNode;
  title: string;
  line?: string;
  detail?: string;
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={ref}
      aria-hidden="true"
      style={{
        position: "absolute",
        left: -99999,
        top: -99999,
        width: SIDE,
        height: SIDE,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 24,
        padding: "80px 80px 130px",
        boxSizing: "border-box",
        color: "white",
        fontFamily: TEXT_FACE,
        textAlign: "center",
        backgroundColor: THEME.bg,
      }}
    >
      {art}
      <div
        style={{
          marginTop: 24,
          fontSize: 68,
          fontWeight: 700,
          lineHeight: 1.1,
          letterSpacing: "-0.01em",
        }}
      >
        {title}
      </div>
      {line && (
        <div style={{ fontSize: 40, fontWeight: 600, lineHeight: 1.25 }}>
          {line}
        </div>
      )}
      {detail && (
        <div style={{ fontSize: 34, fontWeight: 600, opacity: 0.7 }}>
          {detail}
        </div>
      )}
      <svg
        viewBox={MARK_VIEWBOX}
        aria-hidden="true"
        style={{ position: "absolute", left: 64, bottom: 64, height: 56 }}
      >
        <path d={MARK_BAR} fill={THEME.brand} />
        <path d={MARK_STEM} fill={THEME.brand} />
      </svg>
    </div>
  );
}
