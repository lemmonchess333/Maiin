/**
 * A Space as a photo tile that opens it, and the sideways row of them: the
 * directory on Together, and "Join another" on the Feed's Spaces.
 */
import { Link } from "react-router-dom";
import { Check, Users } from "lucide-react";
import InlineNumerals from "@/components/ui/InlineNumerals";
import PhotoCaption from "@/components/ui/PhotoCaption";
import SectionHeading from "@/components/ui/SectionHeading";
import { PRESS_CARD, PRESS_PHOTO } from "@/components/ui/buttonClasses";
import { localDateString } from "@/lib/dateHelpers";
import { spaceEditorialImage } from "@/lib/editorialImages";
import { FILLING_UP, roomPeople } from "@/lib/fillingUp";
import { cn } from "@/lib/utils";
import { raceDistanceLabel } from "./raceBrowse";
import { rememberRaceCover } from "./raceCover";
import { formatRaceEventDate } from "./raceDates";
import { SPACE_MEMBER_COUNT_MIN_VISIBLE, type SpaceDef } from "./spaceDefs";
import { SPACE_ICONS, spaceColour } from "./spaceLook";
import type { SpaceDirectoryEntry } from "./useSpacesDirectory";

/* The same accents as chip INK — theme-aware -strong steps for the
   tinted (no-photo) chips, where the raw identities measured ~3.1:1 as
   10-11px text on the light card (2026-08-22 frame sweep). Photo chips
   don't use this: a fixed white pill can't take a theme-aware ink, so
   they carry the scrim register instead. */
const ACCENT_INK: Record<SpaceDef["accent"], string> = {
  running: "hsl(var(--running-strong))",
  lifting: "hsl(var(--lifting-strong))",
  brand: "hsl(var(--lifting-strong))",
};

/* An interest Space is a smaller card than a race: its name and one line
   are all it carries, and the row shows more of them at once. */
const TILE_SIZE = {
  small: { box: "w-[160px] h-[136px]", name: "text-sm" },
  regular: { box: "w-[236px] h-[148px]", name: "text-base" },
  /* In a grid, as the way in for someone in no Space yet: what it is for
     is under its name, so the height follows the text. */
  grid: { box: "w-full h-[max(136px,10em)]", name: "text-sm" },
} as const;

/** A Space's photo filling its box, or its icon where it has none. */
export function SpacePicture({ def }: { def: SpaceDef }) {
  const photo = spaceEditorialImage(def.id);
  const Icon = SPACE_ICONS[def.icon] ?? Users;
  return photo ? (
    <img
      src={photo}
      alt=""
      aria-hidden
      className="absolute inset-0 size-full object-cover"
    />
  ) : (
    <Icon
      size={96}
      className="absolute -right-3 -bottom-4"
      style={{
        color: spaceColour(def),
        opacity: 0.16,
        transform: "rotate(-10deg)",
      }}
      aria-hidden
    />
  );
}

export function SpaceTile({
  entry,
  size,
}: {
  entry: SpaceDirectoryEntry;
  size: keyof typeof TILE_SIZE;
}) {
  const { def, memberCount, joined } = entry;
  const photo = spaceEditorialImage(def.id);
  const accent = (alpha?: number) => spaceColour(def, alpha);
  const people = roomPeople(memberCount, SPACE_MEMBER_COUNT_MIN_VISIBLE);
  const event = def.kind === "race" ? def.event : undefined;

  return (
    <Link
      to={`/space/${def.id}`}
      onClick={event && photo ? rememberRaceCover : undefined}
      className={cn(
        "relative shrink-0 snap-start rounded-2xl overflow-hidden",
        event && "w-[236px]",
        !event && "surface-flat",
        photo ? PRESS_PHOTO : PRESS_CARD
      )}
    >
      <div
        className={cn(
          "relative overflow-hidden",
          TILE_SIZE[size].box,
          event && "min-h-[10em]"
        )}
        style={photo ? undefined : { backgroundColor: accent(0.08) }}
      >
        {/* Every photo card on the one dark shade (PhotoCaption's scrim),
          with no tint of its own, so the white words read alike on each. */}
        <SpacePicture def={def} />

        {/* The card is named by its words, so the caption comes first in
          the page's order and the Space's name leads its name, "space"
          unseen after it, then the tags drawn over the picture: Voice Control is spoken to with the
          words on the screen (WCAG 2.5.3, Label in Name). The tags are
          placed absolutely, so the order moves nothing on the card.
          The name takes two lines before it gives way, on every card, so
          a long name wraps at a word rather than being cut on its first
          line. The tags below sit over the caption's scrim (z-10), which
          reaches them at larger text. */}
        <PhotoCaption onPhoto={!!photo} className="px-3.5">
          <p
            className={`${TILE_SIZE[size].name} font-bold leading-tight line-clamp-2 break-words ${
              photo ? "text-white" : "text-foreground"
            }`}
          >
            {def.name}
          </p>
          <span className="sr-only"> space</span>
          {size === "grid" && (
            <p
              className={`mt-0.5 text-micro font-medium line-clamp-5 ${
                photo ? "text-white/85" : "text-muted-foreground"
              }`}
            >
              {def.tagline}
            </p>
          )}
          {(event || people) && (
            <p
              className={`text-micro font-medium mt-0.5 flex items-center gap-1 ${
                photo ? "text-white/85" : "text-muted-foreground"
              }`}
            >
              {event ? (
                <span className="flex flex-wrap items-baseline gap-x-1.5">
                  <span className="font-mono tabular-nums">
                    {event.dateKey < localDateString()
                      ? "Next date TBA"
                      : formatRaceEventDate(event)}
                  </span>
                  <span>
                    {event.city} {event.countryFlag}
                  </span>
                </span>
              ) : (
                <>
                  <Users className="size-3" aria-hidden />
                  {people === "fillingUp" ? (
                    <span>{FILLING_UP}</span>
                  ) : (
                    <span>{people?.count.toLocaleString()} members</span>
                  )}
                </>
              )}
            </p>
          )}
        </PhotoCaption>
        {event && (
          <span
            className={`absolute z-10 top-2.5 left-2.5 inline-flex items-center px-2 py-0.5 rounded-full text-micro font-semibold ${
              photo
                ? "bg-black/55 text-white backdrop-blur-sm transparency-reduce:backdrop-blur-none transparency-reduce:bg-black!"
                : ""
            }`}
            /* Same chip grammar as Joined. On a photo the pill is the SCRIM
             register (photo-overlay text is white-over-dark-scrim in both
             themes — THEME.scrim's rule): the previous white pill carried
             the accent as ink, which measured 3.19:1 at this size on the
             fixed white — in BOTH themes, since the pill never changed.
             On the themed fallback card the tint stays and the ink takes
             the accent's -strong step. */
            style={
              photo
                ? undefined
                : { background: accent(0.12), color: ACCENT_INK[def.accent] }
            }
          >
            <span>
              <InlineNumerals>{raceDistanceLabel(event)}</InlineNumerals>
            </span>
          </span>
        )}

        {joined && (
          <span
            className={`absolute z-10 top-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-micro font-semibold ${
              photo
                ? "bg-black/55 text-white backdrop-blur-sm transparency-reduce:backdrop-blur-none transparency-reduce:bg-black!"
                : ""
            }`}
            style={
              photo
                ? undefined
                : { background: accent(0.12), color: ACCENT_INK[def.accent] }
            }
          >
            <Check className="size-3" aria-hidden />
            Joined
          </span>
        )}
      </div>
    </Link>
  );
}

export function SpaceTileRow({
  hideLabel = false,
  label,
  entries,
  size,
}: {
  hideLabel?: boolean;
  label: string;
  entries: SpaceDirectoryEntry[];
  size: keyof typeof TILE_SIZE;
}) {
  return (
    <div className="space-y-2">
      {!hideLabel && (
        <SectionHeading as="h3" size="compact">
          {label}
        </SectionHeading>
      )}
      {/* -mx-[16px]/px-[16px] (the page gutter, px) bleeds the scroller to the screen edge so the
          peeking next card invites the swipe (the Runna affordance).
          data-no-page-swipe: a horizontal swipe to scroll this carousel
          must NOT be hijacked by the page/tab swipe-navigation gesture
          (useSwipeNavigation hard-blocks from inside this scroller). */}
      {/* scroll-pl-4: with MANDATORY snap and no scroll-padding,
          scrollLeft 0 is not a valid snap position (the first card's
          snap edge sits 16px in), so the engine snapped to 16 at load
          and pulled card 1 flush to the viewport edge — cancelling the
          px-4 inset on every carousel (2026-08-22 frame sweep). */}
      <div
        data-no-page-swipe
        className="flex gap-3 overflow-x-auto snap-x snap-mandatory -mx-[16px] px-[16px] scroll-pl-[16px] pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="list"
        aria-label={label}
      >
        {entries.map((entry) => (
          <div role="listitem" key={entry.def.id} className="contents">
            <SpaceTile entry={entry} size={size} />
          </div>
        ))}
      </div>
    </div>
  );
}
