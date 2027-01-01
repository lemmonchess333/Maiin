/**
 * The races and Spaces directory at the head of Together's Discover
 * section (Spc1 PR2; first since Soc16, as the page's pictures). Horizontally snap-scrolling photo cards, the Runna
 * Spaces pattern: each card is a full-bleed editorial photo
 * (`space-<id>` stems) under the one dark shade every photo card uses,
 * with the space name over it. Until photos land the card renders the
 * designed fallback band (accent gradient + ghosted icon, the same
 * grammar as the challenge hero). Interest Spaces are the smaller cards.
 *
 * Races & Events (races plan PR2): the first row, of race-kind spaces,
 * with the race's distance chip and date + city under the name (Runna's
 * card anatomy), soonest first, then evergreen races awaiting their next
 * date, filtered by a row of chips.
 *
 * The line under a Space's name is its member count, and only a real one
 * (Spc1c): from SPACE_MEMBER_COUNT_MIN_VISIBLE it says how many, and under
 * it the Space says it is filling up (App1 Q6, `src/lib/fillingUp.ts`),
 * since every Space is offered from a person's first day however few
 * people are on Tropos. While the count is unknown it says neither. How
 * many posts a Space had this week is not read here (the directory reads
 * a member count and membership only), so no card says it. No animation
 * loops (WKWebView).
 *
 * Search lives in the Social header overlay, using searchOnly mode to find
 * any Space or race by name or city. Together itself has only browse rows.
 */
import { useMemo, useState } from "react";
import EmptyState from "@/components/ui/EmptyState";
import { rememberRaceCover } from "./raceCover";
import RaceFilterChips from "./RaceFilterChips";
import { ALL_RACE_FILTERS, UK_RACE_FILTERS } from "./raceBrowse";
import { Link } from "react-router-dom";
import { Search, Users, X } from "lucide-react";
import SectionHeading from "@/components/ui/SectionHeading";
import { IconButton } from "@/components/ui/IconButton";
import {
  SPACE_SEARCH_MIN_LENGTH,
  searchKey,
  searchSpaces,
} from "./spaceSearch";
import { spaceEditorialImage } from "@/lib/editorialImages";
import { localDateString } from "@/lib/dateHelpers";
import { formatRaceEventDate } from "./raceDates";
import { RaceIcon } from "@/components/icons/TroposIcons";
import { dataColour } from "@/lib/theme";
import type { SpaceDef } from "./spaceDefs";
import { SPACE_ICONS, spaceColour } from "./spaceLook";
import { SpaceTileRow } from "./SpaceTiles";
import { useSpacesDirectory } from "./useSpacesDirectory";
import { PRESS_CARD } from "@/components/ui/buttonClasses";
import { cn } from "@/lib/utils";

/** One Space found by a search: its picture, its name, and its race day
 *  and city or its tagline. */
function SpaceSearchRow({ def }: { def: SpaceDef }) {
  const photo = spaceEditorialImage(def.id);
  const Icon = SPACE_ICONS[def.icon] ?? Users;
  const event = def.kind === "race" ? def.event : undefined;
  const past = event ? event.dateKey < localDateString() : false;
  return (
    /* The picture and the margins in px, so larger text does not take the
       room the name needs. */
    <Link
      to={`/space/${def.id}`}
      onClick={event && photo ? rememberRaceCover : undefined}
      className={cn(
        "flex items-center gap-[12px] min-h-14 rounded-xl bg-card surface-flat p-[12px]",
        PRESS_CARD
      )}
    >
      <span
        className="relative size-[44px] shrink-0 overflow-hidden rounded-lg"
        style={photo ? undefined : { background: spaceColour(def, 0.15) }}
        aria-hidden
      >
        {photo ? (
          <img src={photo} alt="" className="size-full object-cover" />
        ) : (
          <Icon
            className="absolute inset-0 m-auto size-5"
            style={{ color: spaceColour(def) }}
          />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold leading-tight text-foreground line-clamp-2 break-words">
          {def.name}
        </span>
        <span className="mt-0.5 block text-micro text-muted-foreground truncate">
          {event ? (
            <>
              <span className={past ? undefined : "font-mono tabular-nums"}>
                {past ? "Next date TBA" : formatRaceEventDate(event)}
              </span>
              {" · "}
              {event.city} {event.countryFlag}
            </>
          ) : (
            def.tagline
          )}
        </span>
      </span>
    </Link>
  );
}

/** The directory's search field: a query, and a way to clear it. */
function SpaceSearchField({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <div className="relative" role="search">
      <Search
        className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none"
        aria-hidden="true"
      />
      <input
        type="search"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        placeholder="Search spaces"
        aria-label="Search spaces"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="ds-input pl-10 pr-11 text-base text-foreground placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
      />
      {value.length > 0 && (
        <IconButton
          onClick={() => onChange("")}
          aria-label="Clear search"
          icon={<X />}
          className="absolute right-0.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        />
      )}
    </div>
  );
}

export default function SpacesDirectory({
  searchOnly = false,
  query: heldQuery,
  onQueryChange,
}: {
  searchOnly?: boolean;
  /** What is typed, when the page holds it: Social's search keeps it while
   *  People is showing, which takes this off the page. */
  query?: string;
  onQueryChange?: (query: string) => void;
} = {}) {
  const [filters, setFilters] = useState(UK_RACE_FILTERS);
  const { entries, upcomingRaces } = useSpacesDirectory(
    true,
    filters,
    searchOnly ? { skipCounts: true } : undefined
  );
  const [ownQuery, setOwnQuery] = useState("");
  const query = heldQuery ?? ownQuery;
  const setQuery = onQueryChange ?? setOwnQuery;
  /* Every Space a search can find: every interest Space and every race,
     whatever the chips say, in the directory's own order. */
  const searchable = useMemo(
    () => [
      ...entries.filter((e) => e.def.kind !== "race").map((e) => e.def),
      ...upcomingRaces,
    ],
    [entries, upcomingRaces]
  );

  const interest = entries.filter((e) => e.def.kind !== "race");
  const races = entries.filter((e) => e.def.kind === "race");
  const showRaces = upcomingRaces.length > 0;
  if (entries.length === 0 && !showRaces) return null;
  const searching =
    searchOnly && searchKey(query).length >= SPACE_SEARCH_MIN_LENGTH;
  const results = searching ? searchSpaces(searchable, query) : [];

  return (
    <div className="space-y-4">
      {searchOnly && <SpaceSearchField value={query} onChange={setQuery} />}
      {/* Always in the page, so a screen reader hears each new count. */}
      <p className="sr-only" aria-live="polite">
        {searching
          ? results.length === 1
            ? "1 space found"
            : `${results.length} spaces found`
          : ""}
      </p>
      {searchOnly && searching ? (
        results.length > 0 ? (
          <div className="space-y-2" role="list" aria-label="Spaces found">
            {results.map((def) => (
              <div role="listitem" key={def.id}>
                <SpaceSearchRow def={def} />
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            compact
            icon={Search}
            headline="No matching spaces"
            sub="Try a race’s name or its city."
            action={{
              label: "Clear search",
              variant: "secondary",
              onClick: () => setQuery(""),
            }}
          />
        )
      ) : null}
      {searchOnly && !searching && (
        <p className="text-sm text-muted-foreground">
          Search by Space, race name or city.
        </p>
      )}
      {!searchOnly && showRaces && (
        <section className="space-y-2" aria-label="Races & events">
          <SectionHeading as="h3" size="compact">
            Races & events
          </SectionHeading>
          <RaceFilterChips value={filters} onChange={setFilters} />
          {races.length > 0 ? (
            <SpaceTileRow
              label="Race directory"
              entries={races}
              size="regular"
              hideLabel
            />
          ) : (
            <EmptyState
              compact
              icon={RaceIcon}
              accent={dataColour("running")}
              headline="No matching races"
              sub="Try another country or distance."
              action={{
                label: "Clear filters",
                variant: "secondary",
                onClick: () => setFilters(ALL_RACE_FILTERS),
              }}
            />
          )}
        </section>
      )}
      {!searchOnly && interest.length > 0 && (
        <SpaceTileRow label="Spaces" entries={interest} size="small" />
      )}
    </div>
  );
}
