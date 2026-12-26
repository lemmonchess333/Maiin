/**
 * SettingsGroup / SettingsRow — the grouped list Settings draws its rows in.
 *
 * Set1 locked iOS-style nested pages: a group is one card with hairline
 * dividers under a sentence-case heading, and a row is a label with an
 * optional line under it. A row that opens another page carries a chevron;
 * a row that changes something in place carries its control (`trailing`:
 * a Toggle, a SegmentedControl) and no chevron, so the two never look
 * alike. A destructive row is red text alone, no icon and no chevron (Set1:
 * "Delete account" at the foot of the Account page).
 *
 * `SettingsItem` is the same row with nothing drawn in it, for a control
 * that needs the whole width: a segmented choice, a time, a field.
 *
 * Every Settings page draws its rows through these, and
 * `settingsRows.test.ts` holds them to it. Seven pages of twelve drew
 * their own, in three radii and five left edges, and in light a grey box
 * beside a white card read as a row that was switched off.
 */
import type { ComponentType, ReactNode, SVGProps } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import SectionHeading from "@/components/ui/SectionHeading";

export function SettingsGroup({
  title,
  footer,
  compact = false,
  children,
  className,
}: {
  /** Sentence-case heading above the card. */
  title?: string;
  /** A short note under the card. */
  footer?: ReactNode;
  /** The smaller, inset heading of a `compact` SettingsSection. */
  compact?: boolean;
  /** `SettingsRow`s (each renders an `<li>`). */
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("space-y-2", className)}>
      {title && (
        <SectionHeading
          size={compact ? "compact" : "section"}
          className={compact ? "px-1 leading-snug" : undefined}
        >
          {title}
        </SectionHeading>
      )}
      <ul className="@container rounded-xl bg-card overflow-hidden surface-flat">
        {children}
      </ul>
      {footer && <p className="text-xs text-muted-foreground">{footer}</p>}
    </section>
  );
}

/* The line under a row starts where its words do: past the 16px edge, and
   past the 20px icon and its 12px gap in a row that has one, until larger
   text hides the icon. */
const LINE = "row-divider [--row-start:16px]";
const LINE_PAST_ICON =
  "row-divider [--row-start:48px] @max-[14em]:[--row-start:16px]";

/** A row that is all control: a segmented choice, a time, a field. */
export function SettingsItem({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <li className={cn(LINE, "px-[16px] py-3", className)}>{children}</li>;
}

/** A lucide icon, or one of ours (`TroposIcons`). */
type RowIcon = ComponentType<SVGProps<SVGSVGElement>>;

interface SettingsRowProps {
  label: ReactNode;
  /** One short line under the label. */
  description?: ReactNode;
  icon?: RowIcon;
  /** Icon colour class, for a row that belongs to a sport or to food. */
  iconClassName?: string;
  /** The current value, right-aligned before the chevron. */
  value?: ReactNode;
  /** An in-place control (Toggle, SegmentedControl). A row with one is
   *  not itself a button. */
  trailing?: ReactNode;
  onClick?: () => void;
  /** Opens a page by its address, so the row is a link. */
  to?: string;
  /** Leaves the app (a `mailto:`). It draws no chevron: a chevron is a
   *  page of ours. */
  href?: string;
  /** Said after the row's words, for a row whose tap needs a longer name. */
  "aria-label"?: string;
  /** More under the row's words: a state in ink, or a button of its own. */
  children?: ReactNode;
  /** No line under it, for a row whose control is the item below. */
  divider?: boolean;
  /** Defaults to on for a row that opens something and has no control. */
  chevron?: boolean;
  /** Set on a row that opens something under itself rather than a page:
   *  whether it is open. Its chevron points down, and up once open. */
  expanded?: boolean;
  /** The smaller row of a `compact` SettingsSection. */
  compact?: boolean;
  tone?: "default" | "destructive";
  disabled?: boolean;
}

export function SettingsRow({
  label,
  description,
  icon: Icon,
  iconClassName,
  value,
  trailing,
  onClick,
  to,
  href,
  "aria-label": ariaLabel,
  children,
  divider = true,
  chevron,
  expanded,
  compact = false,
  tone = "default",
  disabled,
}: SettingsRowProps) {
  const destructive = tone === "destructive";
  const showChevron =
    chevron ?? ((!!onClick || !!to) && !trailing && !destructive);
  const chevronMark =
    showChevron &&
    (expanded === undefined ? (
      <ChevronRight
        className="size-[16px] text-muted-foreground shrink-0"
        aria-hidden="true"
      />
    ) : (
      <ChevronDown
        className={cn(
          "size-[16px] text-muted-foreground shrink-0 motion-safe:transition-transform",
          expanded && "rotate-180"
        )}
        aria-hidden="true"
      />
    ));
  const body = (
    <>
      {/* The icon sits bare at 20px, with no chip behind it,
          and gives its room to the label once the row is under 14em
          (larger text on the phone): beside it "Programme" and
          "Subscription" broke mid-word. */}
      {Icon && !destructive && (
        <Icon
          className={cn(
            compact ? "size-[18px]" : "size-[20px]",
            "shrink-0 text-muted-foreground @max-[14em]:hidden",
            iconClassName
          )}
          aria-hidden="true"
        />
      )}
      {/* A row with a control wraps: once the label would be narrower than
          4em (double text on a 320px phone, beside a switch or a 124px
          two-way control) the control drops under it, at the right, rather
          than leaving a column too narrow for "milestones". At the designed
          size the label has 76px or more beside the widest control, so the
          row is one line as before. Under 13em of row (larger text) the
          label asks for 8em, so a switch no longer leaves it a word a
          line. Beside a value it is never narrower than its longest word:
          the value goes under it instead ("Experience" broke before its
          last letter beside "Intermediate" at 320px). */}
      <span
        className={cn(
          "flex-1",
          trailing
            ? "min-w-[min(100%,4em)] @max-[13em]:min-w-[min(100%,8em)]"
            : value !== undefined
              ? "min-w-min @max-[13em]:min-w-[min(100%,8em)]"
              : "min-w-0"
        )}
      >
        {/* Hyphenates a word wider than the room left (only "Subscription"
            beside its plan, on a 320px phone at larger text) rather than
            running under the value. A shorter word goes to the next line
            whole: "Rest be-tween sets" had the room for it. */}
        <span
          className={cn(
            compact ? "text-sm" : "text-base",
            "block font-medium break-words hyphens-auto [-webkit-hyphenate-limit-before:5] [hyphenate-limit-chars:12]",
            destructive ? "text-destructive-strong" : "text-foreground"
          )}
        >
          {label}
        </span>
        {description && (
          /* Wraps, never cut: "Six days runs push, pull and legs twice, so
             each…" stopped before its reason. */
          <span className="block text-xs text-muted-foreground">
            {description}
          </span>
        )}
        {children}
      </span>
      {value !== undefined && (
        /* Shrinks to its longest word and wraps, rather than taking the
           label's room: at larger text "Trial · 12 days left" left
           "Subscription" wider than what remained. Under 13em of row the
           label asks for 8em and the value drops under it, at the right,
           and its chevron goes with it. */
        <span className="ml-auto flex min-w-min items-center gap-3">
          <span className="min-w-min text-right text-base text-muted-foreground">
            {value}
          </span>
          {!trailing && chevronMark}
        </span>
      )}
      {trailing && (
        <span className="ml-auto flex max-w-full min-w-0 shrink-0">
          {trailing}
        </span>
      )}
      {(value === undefined || trailing) && chevronMark}
    </>
  );

  // The row's side padding and chevron are px, as an iOS cell's insets
  // and accessory are: in rem they doubled at the largest text sizes and
  // broke "Notifications" mid-word on a 320pt phone.
  const rowClass = cn(
    "w-full px-[16px] py-3 min-h-[52px] flex items-center gap-3 text-left",
    (trailing || value !== undefined) && "flex-wrap gap-y-2"
  );
  const line = cn(
    Icon && !destructive ? LINE_PAST_ICON : LINE,
    !divider && "after:hidden!"
  );
  const pressClass = cn(
    rowClass,
    "hover:bg-muted/30 active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary motion-safe:transition-colors disabled:opacity-50"
  );

  if (to || href) {
    return (
      <li className={line}>
        {to ? (
          <Link
            to={to}
            onClick={() => haptic()}
            aria-label={ariaLabel}
            className={pressClass}
          >
            {body}
          </Link>
        ) : (
          <a
            href={href}
            onClick={() => haptic()}
            aria-label={ariaLabel}
            className={pressClass}
          >
            {body}
          </a>
        )}
      </li>
    );
  }

  if (onClick && !trailing) {
    return (
      <li className={line}>
        <button
          type="button"
          disabled={disabled}
          aria-label={ariaLabel}
          aria-expanded={expanded}
          onClick={() => {
            haptic();
            onClick();
          }}
          className={pressClass}
        >
          {body}
        </button>
      </li>
    );
  }
  return (
    <li className={line}>
      <div className={rowClass}>{body}</div>
    </li>
  );
}
