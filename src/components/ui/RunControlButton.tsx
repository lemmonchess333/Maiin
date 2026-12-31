/**
 * Tropos design-system RunControlButton primitive.
 *
 * The buttons of a run under way: Pause and Resume, Lock, Lap and Finish.
 * They are the workout's buttons (one shape, the word inside), and separate
 * from `Button` for three things a run needs:
 *
 *   - Size in px. A control keeps its size when the phone's text grows, so
 *     the row still fits at double text. `lg` is 64px tall (Pause, Resume:
 *     hit without looking), `sm` 52px (the row above it).
 *   - Its own ground. The run is dark in both themes, so the fills and
 *     edges are the stage's, not the theme's.
 *   - A required aria-label. It names the action in full ("Pause run");
 *     the word on the button is the short form and is hidden from screen
 *     readers, so nothing is read twice.
 *
 * Until December 2026 these were round pucks in two sizes with the word
 * under each, the only round buttons in the app.
 *
 * Variants:
 *   - neutral   the quiet one: Lock, Lap, Finish
 *   - filled    white on the dark stage, as the workout's Log set is in dark:
 *               Pause
 *   - primary   the run's coral: Resume, the go
 */
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { cn } from "@/lib/utils";
import { PRESS_BUTTON } from "./buttonClasses";

export type RunControlVariant = "neutral" | "filled" | "primary";
export type RunControlSize = "sm" | "lg";

type RunControlButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "children" | "aria-label"
> & {
  "aria-label": string;
  variant?: RunControlVariant;
  size?: RunControlSize;
  /** The word on the button ("Pause"). Decorative: the aria-label is what
   *  a screen reader says. */
  label?: string;
  icon?: ReactNode;
  /** Drawn under the word, over the fill: a hold's progress. */
  underlay?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
};

const BASE_BUTTON = [
  "relative flex w-full items-center justify-center gap-[6px] overflow-hidden",
  "rounded-xl border px-[8px] font-bold leading-none",
  "select-none",
  PRESS_BUTTON,
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stage-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-stage",
  "disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none",
].join(" ");

/** In px, as the padding and gap are: a control keeps its size at larger
 *  text, so three still fit across a small phone. */
const SIZE_STYLE: Record<RunControlSize, React.CSSProperties> = {
  sm: { height: 52, fontSize: 15 },
  lg: { height: 64, fontSize: 18 },
};

/** Inline: the stage's own white steps have no token. */
function variantStyle(variant: RunControlVariant): React.CSSProperties {
  switch (variant) {
    case "primary":
      return {
        // The coral made for white text: on `--running` the word was
        // 3.58:1, and this is 4.5:1 or more in both themes.
        background: "hsl(var(--running-fill))",
        borderColor: "transparent",
        color: "white",
      };
    case "filled":
      return {
        background: "hsl(var(--stage-foreground))",
        borderColor: "transparent",
        color: "hsl(var(--stage))",
      };
    case "neutral":
    default:
      return {
        background: "rgba(255, 255, 255, 0.08)",
        borderColor: "rgba(255, 255, 255, 0.16)",
        color: "hsl(var(--stage-foreground))",
      };
  }
}

function RunControlButton({
  variant = "neutral",
  size = "lg",
  label,
  icon,
  underlay,
  type,
  className,
  ref,
  ...rest
}: RunControlButtonProps) {
  return (
    <button
      ref={ref}
      type={type ?? "button"}
      className={cn(BASE_BUTTON, className)}
      style={{ ...SIZE_STYLE[size], ...variantStyle(variant) }}
      {...rest}
    >
      {underlay}
      {icon ? (
        <span aria-hidden="true" className="relative inline-flex shrink-0">
          {icon}
        </span>
      ) : null}
      {label ? (
        <span aria-hidden="true" className="relative truncate py-0.5">
          {label}
        </span>
      ) : null}
    </button>
  );
}

export { RunControlButton };
export default RunControlButton;
