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
 * A row's icon stands on a small tinted disc (`TintedIcon`), its tint the
 * row's domain and plain without one: the standard for every Settings page
 * (owner, 26 December 2026, DESIGN_DECISIONS §14ba).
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
import TintedIcon, { type IconTone } from "@/components/ui/TintedIcon";

export function SettingsGroup({
  title,
  action,
  footer,
  compact = false,
  children,
  className,
}: {
  /** Sentence-case heading above the card. */
  title?: string;
  /** Beside the heading, at its end: a state all its rows share. */
  action?: ReactNode;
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
          action={action}
          className={compact ? "px-1 leading-snug" : undefined}
        >
          {title}
        </SectionHeading>
      )}
      <ul
        className={cn(
          "@container overflow-hidden bg-card surface-flat",
          compact ? "rounded-xl" : "rounded-2xl"
        )}
      >
        {children}
      </ul>
      {footer && <p className="px-1 text-xs text-muted-foreground">{footer}</p>}
    </section>
  );
}

/**
 * One choice under its heading, on the page itself with no card round it:
 * the theme, how much is felt. Its `SegmentedControl` is the whole width,
 * so the options have room and the heading is their name.
 */
export function SettingsChoice({
  title,
  children,
}: {
  title: string;
  /** The `SegmentedControl` (its `ariaLabel` names it), then any card of
   *  rows that belongs with it. */
  children: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <SectionHeading>{title}</SectionHeading>
      {children}
    </section>
  );
}

/* The line under a row runs from one 16px edge to the other, under the
   disc as well as the words, so a group reads as one card cut in rows. */
const LINE = "row-divider [--row-start:16px]";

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
  /** A picture of its own in the icon's place (a zone's small map). */
  lead?: ReactNode;
  /** What the row is about: the tint of its icon's disc. */
  tone?: IconTone;
  /** The current value, right-aligned before the chevron. */
  value?: ReactNode;
  /** An in-place control (Toggle, SegmentedControl). */
  trailing?: ReactNode;
  /** What a tap on the row does. With `trailing` too, the words are the
   *  button, their chevron stands just before the control, and the control
   *  keeps its own tap: a reminder's row opens its times, its switch turns
   *  it off. */
  onClick?: () => void;
  /** Opens a page by its address, so the row is a link. */
  to?: string;
  /** The index marks its own links so Back can reuse the original list. */
  fromSettings?: boolean;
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
  destructive?: boolean;
  disabled?: boolean;
}

export function SettingsRow({
  label,
  description,
  icon: Icon,
  lead,
  tone = "plain",
  value,
  trailing,
  onClick,
  to,
  fromSettings,
  href,
  "aria-label": ariaLabel,
  children,
  divider = true,
  chevron,
  expanded,
  compact = false,
  destructive = false,
  disabled,
}: SettingsRowProps) {
  const showChevron = chevron ?? ((!!onClick || !!to) && !destructive);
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
  const words = (
    <>
      {/* The icon gives its room to the label once the row is under 14em
          (larger text on the phone): beside it "Programme" and
          "Subscription" broke mid-word. */}
      {Icon && !destructive && (
        <TintedIcon icon={Icon} tone={tone} className="@max-[14em]:hidden" />
      )}
      {lead}
      {/* A row with a control or a value wraps: the label is never narrower
          than its longest word, and what stands beside it drops under it, at
          the right, instead ("Experience" broke before its last letter beside
          "Intermediate" at 320px, and "Distance & pace" beside km and mi).
          Under 13em of row (larger text) the label asks for 8em, so a switch
          no longer leaves it a word a line. */}
      <span
        className={cn(
          "flex-1",
          trailing || value !== undefined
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
            "block font-semibold break-words hyphens-auto [-webkit-hyphenate-limit-before:5] [hyphenate-limit-chars:12]",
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
    </>
  );
  const body = (
    <>
      {words}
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
    "w-full px-[16px] py-3 flex items-center gap-3 text-left",
    // A row with an icon is 68px: its disc, and the air the drawings give it.
    Icon && !destructive ? "min-h-[68px]" : "min-h-[52px]",
    (trailing || value !== undefined) && "flex-wrap gap-y-2"
  );
  const line = cn(LINE, !divider && "after:hidden!");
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
            state={fromSettings ? { fromSettings: true } : undefined}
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

  if (onClick && trailing) {
    /* Two controls in one row, side by side: a button inside a button is
       neither. The words keep the row's own rule for narrow rows, so the
       switch drops under them at the largest text. */
    return (
      <li className={line}>
        <div className="flex flex-wrap items-center">
          <button
            type="button"
            disabled={disabled}
            aria-label={ariaLabel}
            onClick={() => {
              haptic();
              onClick();
            }}
            className={cn(
              pressClass,
              "w-auto min-w-[min(100%,10em)] flex-1 flex-nowrap pr-[10px]"
            )}
          >
            {words}
            {chevronMark}
          </button>
          <span className="ml-auto flex shrink-0 py-[8px] pr-[16px]">
            {trailing}
          </span>
        </div>
      </li>
    );
  }

  if (onClick) {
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
