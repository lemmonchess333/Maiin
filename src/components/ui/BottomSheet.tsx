/**
 * Tropos design-system BottomSheet primitive.
 *
 * Sprint 3 — thin wrapper around vaul's <Drawer.*> that bakes in the
 * Tropos defaults so call sites stop duplicating the same boilerplate:
 *
 *   - Backdrop:      `fixed inset-0 bg-black/50 z-40`
 *   - Content:       `fixed bottom-0 left-0 right-0 z-50 rounded-t-2xl
 *                     flex flex-col bg-background sheet-surface
 *                     safe-area-pb` with max-height the caller supplies
 *                     (default 85vh); `sheet-surface` is the lit rim along
 *                     the top on dark (DS6, components.css)
 *   - Drag handle:   centred 40×4 pill, `sheet-handle`
 *   - Header:        the title at a group heading's size and a round
 *                    close button, with no line under them (§14ba); the
 *                    title is Drawer.Title (aria-labelledby is wired by
 *                    vaul)
 *
 * vaul already provides the heavy lifting (escape-to-close, backdrop
 * dismiss, body scroll lock, drag-to-dismiss). The Sprint 3 value is
 * consistency: every bottom sheet looks and behaves the same and uses
 * Drawer.Title so the title is announced as the accessible name.
 * Pre-Sprint-3 several call sites omitted Drawer.Title — vaul still
 * renders, but screen readers announce "dialog" with no name.
 *
 * Focus is this file's: vaul leaves it on the button behind the sheet, and
 * its trap holds only focus that has come in. It goes to the sheet's name
 * as the sheet opens, unless a field of the sheet's own has it, and back
 * to what opened the sheet once it has gone (`lib/focusPlace`).
 *
 * Children compose the body content below the header (drag handle +
 * title strip). Callers add their own padding inside the children
 * because layouts vary (lists, forms, full-bleed maps, etc.).
 */
import { Drawer } from "vaul";
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { X, type LucideIcon } from "lucide-react";
import { useBackDismiss } from "@/lib/backDismiss";
import { useFocusPlace } from "@/hooks/useFocusPlace";
import { useKeyboardInset } from "@/hooks/useKeyboardInset";
import {
  focusOverlayName,
  giveFocusBack,
  isCovered,
  rememberPlace,
} from "@/lib/focusPlace";
import { cn } from "@/lib/utils";
import { BackButton } from "./BackButton";
import IconButton from "./IconButton";

interface BottomSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Accessible name. Rendered via Drawer.Title so screen readers
   *  announce it as the dialog's name. Pass `null` only if your
   *  body content includes its own labelled-by heading. */
  title: string | null;
  /** Drawn in the header in place of the title, which stays its name: a
   *  figure that has scrolled out of sight. No taller than the 44px close
   *  button, so the header does not move as the two trade places. */
  heading?: ReactNode;
  /** Optional description rendered via Drawer.Description (wired
   *  to aria-describedby by vaul). */
  description?: string;
  /** Buttons beside the close button, each a `SheetDisc`. */
  actions?: ReactNode;
  /** Tailwind max-height utility. Default is `max-h-[85vh]`. */
  maxHeight?: string;
  /** When false, the sheet cannot be dismissed by drag/backdrop/
   *  escape — only by parent state change. Default true. */
  dismissible?: boolean;
  /** A multi-step editor can handle Back without closing the sheet (return
   * to its previous step or ask to discard). This callback is sticky, so
   * repeated Back presses remain trapped while the editor stays open. */
  onBack?: () => void;
  /** Draws a way back before the title, which does what `onBack` does: the
   *  sheet's second step. Its name, for a screen reader. */
  backLabel?: string;
  /** Render no header strip (drag handle + title row). Useful for
   *  full-bleed sheets where the body owns the entire surface
   *  including its own close affordance. Default false. */
  hideHeader?: boolean;
  /** Override the Content element's className for bespoke layouts
   *  (e.g. dark surfaces). Merged with the defaults via cn(). */
  className?: string;
  /** Override the Overlay element's className. Used when a sheet
   *  needs to layer above other sheets/drawers (e.g. a
   *  confirmation sheet opened from inside an active workout's
   *  exercise demo drawer). Default z-index is z-40 for Overlay
   *  and z-50 for Content; override both via this prop + className
   *  to lift the whole sheet above the default stack. */
  overlayClassName?: string;
  children: ReactNode;
}

/** One of the round buttons at the top of a sheet: a 36px disc in the 44px
 *  a finger needs. */
export function SheetDisc({
  label,
  icon: Icon,
  onClick,
}: {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
}) {
  return (
    <IconButton
      variant="ghost"
      aria-label={label}
      icon={
        <span className="flex size-[36px] shrink-0 items-center justify-center rounded-full bg-muted">
          <Icon className="size-[18px]" strokeWidth={2.4} />
        </span>
      }
      onClick={onClick}
      className="text-muted-foreground hover:bg-transparent hover:text-foreground"
    />
  );
}

/**
 * A tap on a question standing over the sheet is not a tap outside it.
 * A finger's tap is told to the sheet once the finger lifts, and by then
 * the question it answered has gone, so the sheet took it for a tap beside
 * itself and closed too: "Edit" on a meal's high figure threw the meal
 * away, and "Keep workout" left the workout. A mouse never showed it.
 */
function keepUnderDialog(event: {
  detail: { originalEvent: Event };
  preventDefault: () => void;
}) {
  const at = event.detail.originalEvent.target;
  if (at instanceof Element && at.closest(OVER_A_SHEET)) event.preventDefault();
}
/** A dialog's panel, and the dim behind it (Dialog.tsx). */
const OVER_A_SHEET = "[role=alertdialog], [role=dialog], [data-dialog-dim]";

export function BottomSheet({
  open,
  onOpenChange,
  title,
  heading,
  description,
  actions,
  maxHeight = "max-h-[85vh]",
  dismissible = true,
  onBack,
  backLabel,
  hideHeader = false,
  className,
  overlayClassName,
  children,
}: BottomSheetProps) {
  // Device/browser BACK closes the sheet instead of navigating the page away.
  // A non-dismissible sheet still registers (with a no-op) so back is trapped,
  // not passed through to the router. See lib/backDismiss.ts.
  useBackDismiss(
    open,
    () => {
      if (onBack) onBack();
      else if (dismissible) onOpenChange(false);
    },
    { sticky: !!onBack }
  );
  /**
   * Lift the sheet clear of the on-screen keyboard.
   *
   * This used to reserve the overlap as `paddingBottom`, which grows a
   * `bottom-0` element UPWARD — the sheet got taller by the keyboard's
   * height while its foot stayed pinned behind the keyboard. On a sheet
   * whose content already fills most of the height (the Start-a-circle
   * form: template chips, a name field, helper line, CTA) the result was
   * the content displaced off the top of the screen with the CTA stranded
   * at the very top edge and a keyboard-sized void beneath it. Filmed on
   * iOS Safari.
   *
   * Moving the sheet's ANCHOR instead keeps its height unchanged and puts
   * its foot exactly on top of the keyboard, which is what the padding was
   * trying to approximate. `maxHeight` is capped against the shrunken
   * visual viewport too, so a tall sheet scrolls internally rather than
   * running off the top.
   */
  const keyboardInset = useKeyboardInset(open);
  const cameFrom = useFocusPlace(open);
  const panel = useRef<HTMLDivElement | null>(null);
  const takePanel = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      panel.current = node;
      if (cameFrom) rememberPlace(node, cameFrom);
    },
    [cameFrom]
  );
  /* A tab left for another page is kept, hidden, with its effects cleaned
     up (Layout's <Activity>), but React does not hide what a portal drew.
     A sheet whose choice both closes it and goes somewhere had its way out
     cut short by that and stayed over the next page, taking its taps: Quick
     start sat on the empty workout it had just opened. So a sheet whose
     page is hidden is not drawn at all. */
  const [onShow, setOnShow] = useState(true);
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the effect running at all is the only word a component gets that its hidden page is back
    setOnShow(true);
    return () => setOnShow(false);
  }, []);
  if (!onShow) return null;

  return (
    <Drawer.Root
      open={open}
      onOpenChange={onOpenChange}
      dismissible={dismissible}
    >
      <Drawer.Portal>
        <Drawer.Overlay
          className={cn(
            /* A dim, not a fog: the page behind stays itself, as under an
               iOS sheet. z-50, so it dims a workout too (that is z-50, and
               the sheet comes after it in the page). */
            "fixed inset-0 z-50 bg-black/30 dark:bg-black/45",
            overlayClassName
          )}
        />
        <Drawer.Content
          /* No description supplied -> explicitly declare there is no
             describedby target (audit batch 4). This is the intentional
             Radix/vaul pattern for suppressing the "missing Description"
             console warning; when a description IS supplied, vaul wires
             aria-describedby automatically and this spread adds nothing. */
          {...(description ? {} : { "aria-describedby": undefined })}
          ref={takePanel}
          onOpenAutoFocus={() => {
            if (panel.current) focusOverlayName(panel.current);
          }}
          /* Told once the sheet is off the page, when the page under it is
             no longer hidden from a screen reader. Still on it, Strict Mode
             ran the effect twice. */
          onCloseAutoFocus={() => {
            if (!cameFrom || !panel.current || panel.current.isConnected)
              return;
            giveFocusBack(cameFrom, panel.current);
            panel.current = null;
          }}
          onEscapeKeyDown={(event) => {
            // The key answers the question over the sheet, not the sheet.
            if (isCovered(panel.current)) event.preventDefault();
          }}
          onPointerDownOutside={keepUnderDialog}
          className={cn(
            "fixed bottom-0 left-0 right-0 z-50 sm:max-w-lg sm:mx-auto",
            /* Full width on a phone, so its rows keep clear of the iPhone
               Duo's side column (0 on a portrait iPhone); from 640 it is a
               phone's width, centred, clear of it already. */
            "max-sm:pl-[var(--safe-left)] max-sm:pr-[var(--safe-right)]",
            "rounded-t-3xl flex flex-col bg-background sheet-surface safe-area-pb",
            maxHeight,
            className
          )}
          style={
            keyboardInset > 0
              ? {
                  bottom: keyboardInset,
                  maxHeight: `calc(100dvh - ${keyboardInset}px)`,
                }
              : undefined
          }
        >
          {hideHeader ? (
            // When the caller hides the visible header strip we
            // still emit visually-hidden Drawer.Title + Drawer.
            // Description elements for the aria-labelledby and
            // aria-describedby wiring vaul does automatically. Both
            // are sr-only so they have zero visual impact but
            // screen readers always get an accessible name AND, if
            // the caller supplied one, a description.
            <>
              {title ? (
                <Drawer.Title className="sr-only">{title}</Drawer.Title>
              ) : null}
              {description ? (
                <Drawer.Description className="sr-only">
                  {description}
                </Drawer.Description>
              ) : null}
            </>
          ) : (
            <>
              {/* Drag handle — vaul styles this as the drag affordance
                  out of the box; this is the visual one Tropos uses. */}
              <div className="flex justify-center pt-3 pb-2">
                <div className="w-10 h-1 rounded-full sheet-handle" />
              </div>
              {title ? (
                /* The buttons take a line of their own, above, once the
                   title's longest word has no room beside them (large text
                   on a narrow phone). `items-end` is the top here. */
                <div className="flex flex-wrap-reverse items-end gap-x-[8px] px-[16px] pb-2">
                  {backLabel && onBack && (
                    <BackButton
                      aria-label={backLabel}
                      onClick={onBack}
                      disabled={!dismissible}
                      className="-mr-[12px] self-end"
                    />
                  )}
                  <div
                    className={cn(
                      "min-w-0 max-w-full grow basis-[min-content]",
                      !heading && "pt-2"
                    )}
                  >
                    <Drawer.Title
                      className={
                        heading
                          ? "sr-only"
                          : "text-h3 font-bold text-foreground break-words hyphens-auto"
                      }
                    >
                      {title}
                    </Drawer.Title>
                    {heading}
                    {description ? (
                      <Drawer.Description className="text-xs text-muted-foreground mt-1">
                        {description}
                      </Drawer.Description>
                    ) : null}
                  </div>
                  {(actions || dismissible) && (
                    <div className="-mr-[4px] ml-auto flex shrink-0">
                      {actions}
                      {dismissible && (
                        <SheetDisc
                          label="Close sheet"
                          icon={X}
                          onClick={() => onOpenChange(false)}
                        />
                      )}
                    </div>
                  )}
                </div>
              ) : null}
            </>
          )}
          {children}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

export default BottomSheet;
