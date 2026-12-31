import { useEffect, useRef, useState, type Ref, type RefObject } from "react";
import { Camera, Mic, MicOff, PenLine, SendHorizontal, X } from "lucide-react";
import IconButton from "@/components/ui/IconButton";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import type { FoodSuggestion } from "@/lib/nlFoodParser";
import { OFF_SEARCH_TROUBLE, type OFFResult } from "@/lib/offSearch";
import FoodSuggestionsDropdown, {
  type PantrySuggestion,
  type QuickAddSection,
  type OnlineSearch,
  type TypedMeal,
} from "./FoodSuggestionsDropdown";
import ScanQuotaIndicator from "./ScanQuotaIndicator";

/* Scan button override shape — matches the existing
   useScanButtonOverrides hook return surface in
   src/components/food/scanButtonOverrides.tsx. Kept here as a
   structural type rather than importing the hook's named type so
   FoodComposerCard doesn't pull in the hook itself. */
interface ScanOverrides {
  /** `origin` is the button's box when tapped: the scanner grows out of
   *  it. */
  onClick: (origin?: DOMRect) => void;
  /** No AI on this plan. The button looks the same either way;
   *  the page hands this to the scanner, which opens on Barcode. */
  locked?: boolean;
}

interface ScanUsageSnapshot {
  loading: boolean;
  remaining: number;
  /** Reads a day on the account's plan; 0 = AI is not on this plan. */
  limit: number;
  resetDate: Date;
}

export interface FoodComposerVoiceControl {
  supported: boolean;
  listening: boolean;
  onToggle: () => void;
}

interface FoodComposerCardProps {
  // ── Input state ────────────────────────────────────────────────
  nlInput: string;
  setNlInput: (v: string) => void;
  nlParsing: boolean;
  inputFocused: boolean;
  setInputFocused: (v: boolean) => void;
  setSuggestionsActive: (v: boolean) => void;
  /** Placeholder string when the input is empty. The parent rotates
   *  through example strings; this component just renders whichever
   *  one it's handed: what a log can look like. */
  placeholderPrompt: string;
  onParse: () => void;
  /** The keyboard's Return: what Send does, or a search for words nothing
   *  can read. The page decides which. */
  onReturn: () => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  // ── Suggestions dropdown ──────────────────────────────────────
  showSuggestions: boolean;
  suggestions: FoodSuggestion[];
  suggestionsFill?: boolean;
  offResults: OFFResult[];
  /** F2d PR 4: "My foods" matches at the top of the dropdown.
   *  Gate-OFF substring search across the user's full favourites
   *  collection — typing 2+ chars is intent enough; no graduation
   *  filter here. Max 3 enforced upstream. */
  pantryResults: PantrySuggestion[];
  /** Empty-focus Quick Add payload (wave2 D) — non-null only while the
   *  input is focused + empty; forwarded straight to the dropdown. */
  quickAdd?: QuickAddSection | null;
  /** The online search for the words as typed; null with too few of them. */
  online?: OnlineSearch | null;
  /** What Send would log, when no food in the list is it. */
  typedMeal?: TypedMeal | null;
  /** Send can log the words as typed, matched in the list or not. */
  typedReadable?: boolean;
  onSelectSuggestion: (s: FoodSuggestion) => void;
  onSelectOff: (food: OFFResult) => void;
  onSelectPantry: (p: PantrySuggestion) => void;
  onEditPantryPortion: (p: PantrySuggestion) => void;
  onOpenMyFoods?: () => void;
  // ── Scan + voice + manual log ─────────────────────────────────
  scanUsage: ScanUsageSnapshot;
  scanOverrides: ScanOverrides;
  voice?: FoodComposerVoiceControl;
  onManualOpen: () => void;
  ref?: Ref<HTMLDivElement>;
}

/** How long the list must hold still before it is read out. */
const LIST_SETTLES_MS = 700;

/** `text` once it has stopped changing; an empty one at once. */
function useSettled(text: string): string {
  const [settled, setSettled] = useState("");
  useEffect(() => {
    const timer = setTimeout(
      () => setSettled(text),
      text ? LIST_SETTLES_MS : 0
    );
    return () => clearTimeout(timer);
  }, [text]);
  return settled;
}

const foodCount = (n: number) => `${n} ${n === 1 ? "food" : "foods"}`;

/** The list in a line, for a reader that cannot see it open. */
function foodListNews({
  onPhone,
  readable,
  online,
  onlineFoods,
}: {
  onPhone: number;
  readable: boolean;
  online: OnlineSearch["state"] | undefined;
  onlineFoods: number;
}): string {
  if (online === "searching") return "Searching online…";
  if (online === "found") return `${foodCount(onlineFoods)} found online`;
  if (online === "none") return "No foods found online";
  if (online === "failed" || online === "busy")
    return OFF_SEARCH_TROUBLE[online];
  if (onPhone > 0) return `${foodCount(onPhone)} found`;
  // By the name its button is read out as.
  return readable
    ? "No match in the list. Log meal logs what you typed."
    : "No foods found";
}

/**
 * The Food page's input surface: one field holding the manual-entry
 * pencil, the NL textarea (what was eaten) with the send button trailing
 * it, and the camera at its end; then the suggestions dropdown and the
 * conditional quota caption. Food's Pro offer is the page's, at its foot
 * (`FoodProOffer`).
 *
 * The field asks for no meal (the owner, 11 November 2026). The page
 * files a log under the meal the clock says, and the sheet a diary row
 * opens moves it to another. A row of four meal pills headed the field
 * until Food11, and one meal chip with a menu stood in it for a day
 * after: of ten food apps' logging flows, none has a row of meals, and
 * the four whose diary is a time-ordered log, as this one is, ask for no
 * meal at all.
 *
 * The pencil alone turned out to be too quiet a way in: in the renders it
 * read as decoration. Mob2 (call 4) names it again, as a "Quick add" row
 * at the foot of the focused box's Log again list, where the form takes
 * calories with no name. The pencil stays as the shortcut beside the
 * text.
 *
 * Extracted from src/pages/Food.tsx — the page previously inlined
 * ~170 lines of composer markup that wove together five distinct
 * sub-controls. Lifting them into one component cuts the parent
 * down and gives the composer a single review surface; the prop
 * boundary is intentionally wide because the parent owns the
 * orchestrating state (saving, target meal, scan quota, etc.) and
 * we don't want this component duplicating that source of truth.
 *
 * `suggestionsRef` is forwarded so the parent's outside-click
 * dismissal can resolve the dropdown's bounding box without a
 * separate ref handshake. The textarea ref is passed by prop
 * because the parent needs to imperatively `.focus()` it from the
 * scanner-permission-denied fallback path.
 */
function FoodComposerCard({
  nlInput,
  setNlInput,
  nlParsing,
  inputFocused,
  setInputFocused,
  setSuggestionsActive,
  placeholderPrompt,
  onParse,
  onReturn,
  inputRef,
  showSuggestions,
  suggestions,
  suggestionsFill,
  offResults,
  pantryResults,
  quickAdd = null,
  online = null,
  typedMeal = null,
  typedReadable = false,
  onSelectSuggestion,
  onSelectOff,
  onSelectPantry,
  onEditPantryPortion,
  onOpenMyFoods,
  scanUsage,
  scanOverrides,
  voice,
  onManualOpen,
  ref: suggestionsRef,
}: FoodComposerCardProps) {
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelBlur = () => {
    if (blurTimer.current !== null) clearTimeout(blurTimer.current);
    blurTimer.current = null;
  };
  useEffect(
    () => () => {
      if (blurTimer.current !== null) clearTimeout(blurTimer.current);
    },
    []
  );
  /* In the field or with something written in it. */
  const voiceListening = Boolean(voice?.supported && voice.listening);
  const typing = inputFocused || voiceListening || nlInput.trim() !== "";
  const showVoiceButton = Boolean(voice?.supported);
  const showSendButton = !voiceListening && Boolean(nlInput.trim());
  /* A search of our own drops what a keyboard had focused, and the list
     closes when the composer loses it. */
  const onlineFromField = online && {
    ...online,
    onSearch: () => {
      inputRef.current?.focus();
      online.onSearch();
    },
  };
  const listNews = useSettled(
    showSuggestions && nlInput.trim().length >= 2
      ? foodListNews({
          onPhone:
            pantryResults.length + suggestions.length ||
            (typedMeal !== null ? 1 : 0),
          readable: typedReadable,
          online: online?.state,
          onlineFoods: offResults.length,
        })
      : ""
  );

  return (
    <div
      onFocus={cancelBlur}
      onBlur={(event) => {
        // Tab moves through the send/scan controls to suggestion rows.
        // Keep the entire composer open while focus stays in that region.
        if (event.currentTarget.contains(event.relatedTarget as Node | null))
          return;
        cancelBlur();
        blurTimer.current = setTimeout(() => {
          setInputFocused(false);
          setSuggestionsActive(false);
          blurTimer.current = null;
        }, 200);
      }}
    >
      <div className="relative">
        {/* The field is the whole row; the dropdown sits below it at
            the row's full width, outside the field so it can never
            stretch a control in it. */}
        <div data-guide-anchor="food-composer">
          {/* One field holding the pencil, the text and the camera. Its
              box (the field primitive's edge, fill and radius) is drawn
              by a layer under the three, so each of them, the text box
              included, is the full height of the row. It is one row at
              every width: the pencil and the camera are 92px between
              them, which leaves the text 196px on a 320px phone. Focus is
              one ring, in food's orange, drawn over the box's own edge: a
              white ring outside an orange one read as two boxes, and a tap
              on a phone's text box always counts as `:focus-visible`. */}
          <div className="group/field relative flex min-w-0 items-stretch">
            <div
              aria-hidden="true"
              data-field-box=""
              className="ds-input-box pointer-events-none absolute inset-0 group-has-[textarea:focus-visible]/field:outline-2 group-has-[textarea:focus-visible]/field:-outline-offset-1 group-has-[textarea:focus-visible]/field:outline-nutrition-strong"
              style={{
                borderColor:
                  inputFocused || voiceListening
                    ? "var(--ds-color-input-border-focus-nutrition)"
                    : undefined,
                boxShadow:
                  inputFocused || voiceListening
                    ? "var(--ds-shadow-input-focus-nutrition)"
                    : undefined,
              }}
            />
            {/* The pencil is a manual-entry shortcut — a 44px button
                that leads the field. The named way to the same form is
                the Quick add row in the focused box's list (Mob2, call
                4); the dropdown's row for an online search with no
                answer offers it as Log manually. It is there while the
                field is at rest and goes once the person is typing, when
                the text starts at the field's own 12px inset as in any
                text box. */}
            {!typing && (
              <button
                type="button"
                onClick={() => {
                  haptic();
                  setSuggestionsActive(false);
                  onManualOpen();
                }}
                aria-label="Enter manually"
                className="relative z-[1] size-[44px] shrink-0 self-center inline-flex items-center justify-center rounded-lg text-muted-foreground active:scale-90 transition"
              >
                <PenLine className="size-4" />
              </button>
            )}
            <textarea
              ref={inputRef}
              value={nlInput}
              onChange={(e) => {
                setNlInput(e.target.value);
                // A send that had to stop closed the list.
                setSuggestionsActive(true);
              }}
              onFocus={() => {
                setSuggestionsActive(true);
                setInputFocused(true);
              }}
              onKeyDown={(e) => {
                // Return does what Send does. It used to close the open
                // list first and log on a second press, with nothing on
                // screen to say so, and read as a dead key.
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (!nlInput.trim()) {
                  setSuggestionsActive(false);
                  return;
                }
                if (nlParsing) return;
                haptic();
                onReturn();
              }}
              placeholder={
                voiceListening
                  ? "Listening… say what you ate"
                  : placeholderPrompt
              }
              aria-label="What did you eat"
              rows={1}
              maxLength={500}
              /* min-h-[48px]: the row's height, the camera's at its
                 end. A floor, not a height, so a line of larger text on
                 the phone still fits; the pencil and the camera stay in
                 px, as iOS keeps a control's size when the text grows.
                 `field-sizing-content` grows the field a line when what
                 is typed wraps, up to max-h-40; where it is unsupported
                 the field stays one line. py-[14px] centres one 20px
                 line in the 48px row. `block`, because an inline
                 textarea sits on a text baseline and leaves a gap under
                 it.

                 The text box draws no box of its own: the layer under
                 it does, so the box takes in the pencil and the camera
                 too. The right edge clears the send button only while
                 there is text for it to send. The placeholder is one
                 line and ends in "…" if it does not fit: it changes
                 every few seconds, and a longer example that wrapped
                 would move the page each time. */
              className={cn(
                "relative z-[1] block min-h-[48px] max-h-40 min-w-0 flex-1 field-sizing-content resize-none border-0 bg-transparent py-[13px] text-sm text-foreground placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap",
                typing ? "pl-3" : "pl-0.5",
                showSendButton ? "pr-11 min-[360px]:pr-[84px]" : "pr-1"
              )}
              /* The global rule for a plain text box draws a focus ring
                 on it; this one's focus ring is painted on the outer
                 multi-control wrapper via `has-[textarea:focus-visible]`. */
              style={{ outline: "none", boxShadow: "none" }}
            />
            {/* Clear and Send are there only while there is text. They sit
                at the end of the text, before the voice/camera controls, so
                the camera never moves under a thumb. */}
            {showSendButton && (
              <div
                className={cn(
                  "absolute top-1/2 z-[2] flex -translate-y-1/2 items-center gap-2",
                  showVoiceButton && (!typing || voiceListening)
                    ? "right-[98px]"
                    : "right-[54px]"
                )}
              >
                {/* Clear, where there is width for it: under 360 px the
                    words need the room more. */}
                <IconButton
                  variant="ghost"
                  aria-label="Clear"
                  icon={<X className="size-[20px]" />}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    haptic("light");
                    setNlInput("");
                    inputRef.current?.focus();
                  }}
                  className="-m-[6px] text-muted-foreground max-[359px]:hidden"
                />
                <button
                  type="button"
                  onClick={() => {
                    haptic();
                    onParse();
                  }}
                  disabled={nlParsing}
                  aria-label="Log meal"
                  className={cn(
                    "p-[6px] relative before:absolute before:-inset-[6px] before:content-[''] rounded-lg text-nutrition-strong transition active:scale-90",
                    nlParsing ? "opacity-50" : ""
                  )}
                >
                  <SendHorizontal className="size-[20px]" />
                </button>
              </div>
            )}
            {/* Voice dictation stays available at rest and while actively
                listening; tucked away while manually typing so narrow
                320px phones keep comfortable input width. */}
            {showVoiceButton && voice && (!typing || voiceListening) && (
              <IconButton
                variant="ghost"
                aria-label={
                  voiceListening ? "Stop voice input" : "Dictate a meal"
                }
                aria-pressed={voiceListening}
                icon={
                  voiceListening ? (
                    <MicOff className="size-[20px] motion-safe:animate-pulse" />
                  ) : (
                    <Mic className="size-[20px]" />
                  )
                }
                onClick={() => {
                  haptic("light");
                  setSuggestionsActive(false);
                  voice.onToggle();
                }}
                className={cn(
                  "relative z-[1] size-[44px] shrink-0 self-center hover:bg-transparent",
                  voiceListening
                    ? "text-nutrition-strong"
                    : "text-muted-foreground"
                )}
              />
            )}
            {/* Scan: a camera at the end of the field, in the food
                orange, with a 48px tap area and no fill (Food11 call 3;
                the owner, 11 November 2026: as the food apps do it).
                Of five text fields with a scan control seen across four
                apps, three held it inside the field as an icon and none
                drew a filled button. It replaces the filled square
                beside the field of 23 September 2026, which had itself
                replaced a 20px icon that read as decoration; this one
                is 24px and keeps the colour. VoiceOver hears "Scan a
                meal". It is the only camera on the page.

                It stays put while there is text: the send button comes
                in before it.

                Every account gets the same control. A locked account
                (no photo scans on its tier) opens the scanner on
                Barcode, which is free, and the photo tabs there carry
                the Pro offer: the scanner reads `scanOverrides.locked`,
                not this button. The tap hands over the button's box,
                which the scanner grows out of. */}
            <IconButton
              variant="ghost"
              size="lg"
              aria-label="Scan a meal"
              icon={<Camera className="size-[24px]" />}
              onClick={(e) => {
                scanOverrides.onClick(e.currentTarget.getBoundingClientRect());
              }}
              className="relative z-[1] size-[48px] shrink-0 self-center text-nutrition-strong hover:bg-transparent"
            />
          </div>
        </div>
        {/* What the list holds, said once the typing pauses. It is here
            before the list is, or a reader has nothing to watch. */}
        <p role="status" className="sr-only">
          {listNews}
        </p>
        {showSuggestions && (
          <FoodSuggestionsDropdown
            ref={suggestionsRef}
            suggestions={suggestions}
            suggestionsFill={suggestionsFill}
            offResults={offResults}
            pantryResults={pantryResults}
            quickAdd={quickAdd}
            online={onlineFromField}
            typedMeal={typedMeal}
            onLogTyped={onParse}
            onSelectSuggestion={onSelectSuggestion}
            onSelectOff={onSelectOff}
            onSelectPantry={onSelectPantry}
            onEditPantryPortion={onEditPantryPortion}
            onOpenMyFoods={onOpenMyFoods}
            onLogManually={() => {
              haptic();
              onManualOpen();
            }}
          />
        )}
      </div>
      {voiceListening && (
        <p
          role="status"
          aria-live="polite"
          className="mt-2 flex items-center gap-2 px-1 text-xs font-medium text-nutrition-strong"
        >
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full bg-nutrition-strong motion-safe:animate-pulse"
          />
          Listening. Say e.g. “200g chicken, rice and broccoli”
        </p>
      )}
      {/* The day's AI reads, only once they are nearly gone. */}
      <ScanQuotaIndicator
        limit={scanUsage.limit}
        remaining={scanUsage.remaining}
        loading={scanUsage.loading}
        resetDate={scanUsage.resetDate}
      />
    </div>
  );
}

export default FoodComposerCard;
