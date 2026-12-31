/**
 * Tropos design-system IconButton primitive.
 *
 * Square tap-target wrapper around a single Lucide icon. Used for
 * header chrome (back / settings / menu / close), inline icon
 * affordances (eye toggle, sort toggle), and any other button
 * whose semantics are "icon + aria-label" with no visible text.
 *
 * Pre-Sprint-1 the app had ~12 different hand-rolled icon-button
 * patterns: `p-1`, `p-1.5`, `p-2`, `p-2 -m-0.5`, etc. Most landed
 * under the 44px iOS HIG touch-target floor (`p-2` around a `w-4`
 * icon ≈ 32px). IconButton bakes the floor in.
 *
 * TypeScript enforces `aria-label` at compile time. There is no path
 * to a working IconButton without it — the type signature requires
 * the prop and rejects undefined. This catches the most common a11y
 * regression (icon-only buttons with no accessible name) at the
 * compiler level rather than at axe-audit time.
 *
 * Sizes (square):
 *   - sm   36px — inline icon affordances (under 44px floor; only
 *          acceptable where the parent row provides additional tap
 *          target, e.g. swipe-to-delete row affordance, or where
 *          surrounding padding makes the actual hit area larger)
 *   - md   44px — DEFAULT. Header chrome, close buttons.
 *   - lg   52px — hero close (e.g. ProModal hero close)
 */
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ButtonVariant } from "./Button";
import { PRESS_ROUND, QUIET_PLATE } from "./buttonClasses";

export type IconButtonSize = "sm" | "md" | "lg";

/**
 * `aria-label` is REQUIRED (TypeScript intersects the base button
 * props with `{ "aria-label": string }`). Omitting it fails
 * compilation — the most reliable way to prevent unlabelled icon
 * buttons shipping to production.
 */
type IconButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "children" | "aria-label"
> & {
  "aria-label": string;
  icon: ReactNode;
  variant?: ButtonVariant;
  size?: IconButtonSize;
  loading?: boolean;
  ref?: Ref<HTMLButtonElement>;
};

const BASE_CLASSES = [
  "inline-flex items-center justify-center shrink-0",
  "rounded-full select-none",
  PRESS_ROUND,
  "disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
].join(" ");

/**
 * Same variant palette as <Button>. IconButtons default to `ghost`
 * because the dominant use case (header chrome, close buttons) is
 * unfilled. Filled variants exist for destructive deletes etc.
 */
const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-primary-strong text-primary-foreground hover:bg-primary-strong/90",
  secondary: `${QUIET_PLATE} text-foreground hover:bg-[var(--quiet-hover)]`,
  destructive:
    "bg-destructive text-destructive-foreground hover:bg-destructive/90",
  "destructive-tinted":
    "bg-destructive/10 text-destructive-strong hover:bg-destructive/20 chip-edge",
  ghost: "bg-transparent text-foreground hover:bg-muted",
  outline: `${QUIET_PLATE} text-foreground border border-transparent hover:bg-[var(--quiet-hover)] dark:bg-transparent dark:shadow-none dark:border-border dark:hover:bg-muted`,
  sport: "bg-running-fill text-white hover:bg-running-fill/90",
  // Mirrors Button.tsx — the sport variants resolve via three coral
  // tokens: --running-fill under white, --running/10 as the tint, and
  // --running-strong as the icon colour ON that tint.
  "sport-tinted":
    "bg-running/10 text-running-strong hover:bg-running/15 chip-edge",
  "lifting-tinted":
    "bg-lifting/10 text-lifting-strong hover:bg-lifting/12 chip-edge",
  // Mirrors Button.tsx — nutrition variants resolve via --nutrition /
  // --nutrition-fill / --nutrition-strong. Filled uses the fill step
  // under white; the tint carries the theme-aware text step.
  nutrition: "bg-nutrition-fill text-white hover:bg-nutrition-fill/90",
  "nutrition-tinted":
    "bg-nutrition/10 text-nutrition-strong hover:bg-nutrition/12 chip-edge",
  // Mirrors Button.tsx — the foreground fill, white on dark and ink on
  // light.
  neutral: "bg-foreground text-background hover:bg-foreground/90",
};

/**
 * Square hit-area sizes in px (as Button and Toggle do): iOS icon touch
 * targets stay 44pt at larger text sizes instead of doubling to 88pt and
 * pushing header chrome, sheet titles and table headers off-screen.
 */
const SIZE_CLASSES: Record<IconButtonSize, string> = {
  sm: "size-[36px]",
  md: "size-[44px]",
  lg: "size-[48px]",
};

const ICON_SIZE_CLASS: Record<IconButtonSize, string> = {
  sm: "size-4",
  md: "size-5",
  lg: "size-6",
};

function IconButton({
  variant = "ghost",
  size = "md",
  loading = false,
  disabled,
  icon,
  className,
  type,
  style,
  ref,
  ...rest
}: IconButtonProps) {
  const isInteractive = !disabled && !loading;
  return (
    <button
      ref={ref}
      type={type ?? "button"}
      disabled={!isInteractive}
      aria-busy={loading || undefined}
      className={cn(
        BASE_CLASSES,
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className
      )}
      style={style}
      {...rest}
    >
      {loading ? (
        <Loader2
          aria-hidden="true"
          className={cn("motion-safe:animate-spin", ICON_SIZE_CLASS[size])}
        />
      ) : (
        /* The box is the size's default icon size, and callers routinely
           pass a smaller icon (`size-4` in `md`'s 20px box). Uncentred,
           that icon sat in the box's top-left corner — Food's Pro-hint
           dismiss rendered 3pt above the text it shares a row with. */
        <span
          aria-hidden="true"
          className={cn(
            "inline-flex items-center justify-center",
            ICON_SIZE_CLASS[size]
          )}
        >
          {icon}
        </span>
      )}
    </button>
  );
}

export { IconButton };
export default IconButton;
