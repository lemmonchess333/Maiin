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
 * Before this, each Settings page drew its rows its own way: bordered
 * boxes, chip rows, value text in capitals that silently flipped on tap.
 */
import type { ReactNode } from "react";
import { ChevronRight, type LucideIcon } from "lucide-react";
import type { TroposIcon } from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import SectionHeading from "@/components/ui/SectionHeading";

export function SettingsGroup({
  title,
  footer,
  children,
  className,
}: {
  /** Sentence-case heading above the card. */
  title?: string;
  /** A short note under the card. */
  footer?: ReactNode;
  /** `SettingsRow`s (each renders an `<li>`). */
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("space-y-2", className)}>
      {title && (
        <SectionHeading size="compact" className="px-1">
          {title}
        </SectionHeading>
      )}
      <ul className="@container rounded-xl bg-card overflow-hidden divide-y divide-border/40 surface-flat">
        {children}
      </ul>
      {footer && <p className="px-1 text-xs text-muted-foreground">{footer}</p>}
    </section>
  );
}

interface SettingsRowProps {
  label: ReactNode;
  /** One short line under the label. */
  description?: ReactNode;
  icon?: LucideIcon | TroposIcon;
  /** Icon colour class, for a row that belongs to a sport or to food. */
  iconClassName?: string;
  /** The current value, right-aligned before the chevron. */
  value?: ReactNode;
  /** An in-place control (Toggle, SegmentedControl). A row with one is
   *  not itself a button. */
  trailing?: ReactNode;
  onClick?: () => void;
  /** Defaults to on for a row that opens something and has no control. */
  chevron?: boolean;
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
  chevron,
  tone = "default",
  disabled,
}: SettingsRowProps) {
  const destructive = tone === "destructive";
  const showChevron = chevron ?? (!!onClick && !trailing && !destructive);
  const body = (
    <>
      {/* The icon sits bare at the label's size, with no chip behind it,
          and gives its room to the label once the row is under 14em
          (larger text on the phone): beside it "Programme" and
          "Subscription" broke mid-word. */}
      {Icon && !destructive && (
        <Icon
          className={cn(
            "size-[18px] shrink-0 text-muted-foreground @max-[14em]:hidden",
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
          line. */}
      <span
        className={cn(
          "flex-1",
          trailing
            ? "min-w-[min(100%,4em)] @max-[13em]:min-w-[min(100%,8em)]"
            : value !== undefined
              ? "min-w-0 @max-[13em]:min-w-[min(100%,8em)]"
              : "min-w-0"
        )}
      >
        {/* Hyphenates a word wider than the room left (only "Subscription"
            beside its plan, on a 320px phone at larger text) rather than
            running under the value. */}
        <span
          className={cn(
            "block text-sm font-medium break-words hyphens-auto",
            destructive ? "text-destructive-strong" : "text-foreground"
          )}
        >
          {label}
        </span>
        {description && (
          <span
            className={cn(
              "block text-xs text-muted-foreground",
              // A row with a control beside it wraps rather than clipping
              // its line; a navigation row keeps to two, which at the
              // designed size is one.
              !trailing && "line-clamp-2"
            )}
          >
            {description}
          </span>
        )}
      </span>
      {value !== undefined && (
        /* Shrinks to its longest word and wraps, rather than taking the
           label's room: at larger text "Trial · 12 days left" left
           "Subscription" wider than what remained. Under 13em of row the
           label asks for 8em and the value drops under it, at the right. */
        <span className="ml-auto min-w-min text-right text-sm text-muted-foreground">
          {value}
        </span>
      )}
      {trailing && (
        <span className="ml-auto flex max-w-full min-w-0 shrink-0">
          {trailing}
        </span>
      )}
      {showChevron && (
        <ChevronRight
          className="size-[16px] text-muted-foreground shrink-0"
          aria-hidden="true"
        />
      )}
    </>
  );

  // The row's side padding and chevron are px, as an iOS cell's insets
  // and accessory are: in rem they doubled at the largest text sizes and
  // broke "Notifications" mid-word on a 320pt phone.
  const rowClass = cn(
    "w-full px-[16px] py-3 min-h-[52px] flex items-center gap-3 text-left",
    (trailing || value !== undefined) && "flex-wrap gap-y-2"
  );

  if (onClick && !trailing) {
    return (
      <li>
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            haptic();
            onClick();
          }}
          className={cn(
            rowClass,
            "hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary motion-safe:transition-[transform,background-color] motion-safe:active:scale-[0.99] disabled:opacity-50"
          )}
        >
          {body}
        </button>
      </li>
    );
  }
  return (
    <li>
      <div className={rowClass}>{body}</div>
    </li>
  );
}
