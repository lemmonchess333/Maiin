import {
  Suspense,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { usePresence } from "framer-motion";
import {
  EyeOff,
  Lock,
  MapPin,
  MapPinOff,
  Pencil,
  Route,
  X,
  type LucideIcon,
} from "lucide-react";
import OptionalSummaryBoundary from "@/components/OptionalSummaryBoundary";
import MapDisc from "@/components/run/MapDisc";
import type { ZonePlace } from "@/components/settings/ZoneMap";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import InlineNumerals from "@/components/ui/InlineNumerals";
import OverlayScreen from "@/components/ui/OverlayScreen";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useKeyboardInset } from "@/hooks/useKeyboardInset";
import { useLastRunTrace } from "@/hooks/useLastRunTrace";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { haptic } from "@/lib/haptic";
import { lazyRetry } from "@/lib/lazyRetry";
import type { PrivacyZone } from "@/lib/privacyZones";
import { toast } from "@/lib/toast";
import { nextZoneName, ZONE_SIZES, zoneSizeLabel } from "@/lib/zonePreview";

const ZoneMap = lazyRetry(() => import("@/components/settings/ZoneMap"), {
  reloadOnChunkError: false,
});

/** How far the map runs on under the sheet's round corners, px. */
const UNDER = 28;

/** Where the phone is now, asked for as the page opens: a zone is nearly
 *  always round where someone is standing. */
function hereNow(): Promise<ZonePlace> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocation unavailable"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lon: coords.longitude }),
      reject,
      { enableHighAccuracy: true, timeout: 10_000 }
    );
  });
}

function Fact({
  icon: Icon,
  children,
}: {
  icon: LucideIcon;
  children: string;
}) {
  return (
    <p className="flex gap-3 text-sm leading-snug">
      <span className="flex h-[1lh] shrink-0 items-center">
        <Icon
          aria-hidden="true"
          className="size-[19px] text-muted-foreground"
        />
      </span>
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/**
 * Add a private zone (Location privacy; owner, 26 December 2026,
 * DESIGN_DECISIONS §14bc). A name, a size and a tap used to save a zone
 * round wherever the phone was, unseen. This shows it: the zone stands
 * still, the map is dragged under it, the circle is to scale, and the last
 * run turns to dots where the zone would take it out. Nothing is saved
 * until Save.
 *
 * It says what the save does (`applyPrivacyZones`), which is more than
 * hiding a start or a finish: every part of a run inside is gone before the
 * run is saved, for its own runner too.
 */
export default function ZoneEditor({
  uid,
  zones,
  addZone,
  onClose,
}: {
  uid: string | null | undefined;
  zones: readonly PrivacyZone[];
  addZone: (zone: Omit<PrivacyZone, "id">) => Promise<void>;
  onClose: () => void;
}) {
  const [present, onLeft] = usePresence();
  const titleId = useId();
  const errorId = useId();
  const { isOnline } = useOnlineStatus();
  const keyboard = useKeyboardInset(present);

  const [name, setName] = useState(() =>
    nextZoneName(zones.map((z) => z.name))
  );
  const [naming, setNaming] = useState(false);
  const [nameMissing, setNameMissing] = useState(false);
  const [radiusM, setRadiusM] = useState<number>(500);
  const [saving, setSaving] = useState(false);

  const trace = useLastRunTrace(uid, true);
  /* Where the phone is, or null once it could not say. */
  const [here, setHere] = useState<ZonePlace | null | undefined>(undefined);
  const [tries, setTries] = useState(0);
  const [mapFailed, setMapFailed] = useState(false);
  /* A hand on the map is not pulled away from by a place found late. */
  const [dragged, setDragged] = useState(false);
  /* Under the zone now, once the map is there to show it. */
  const middleRef = useRef<ZonePlace | null>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let current = true;
    hereNow().then(
      (at) => current && setHere(at),
      () => current && setHere(null)
    );
    return () => {
      current = false;
    };
  }, [tries]);

  const lastStart = trace?.[0] ?? null;
  /* The map opens on the last run while the phone looks, and stays there
     when it cannot say; with neither there is nothing to open on. */
  const wanted = here ?? lastStart;
  const [at, setAt] = useState<ZonePlace | null>(null);
  if (wanted && !dragged && (at?.lat !== wanted.lat || at.lon !== wanted.lon))
    setAt({ lat: wanted.lat, lon: wanted.lon });
  const lost = !at && here === null;
  /* A phone that cannot draw the map can still hide where it is. */
  const placed = mapFailed ? !!here : shown;

  const sheetRef = useRef<HTMLDivElement>(null);
  const [cover, setCover] = useState(0);
  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const measure = () => setCover(sheet.offsetHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(sheet);
    return () => observer.disconnect();
  }, []);

  /* Large text can leave the sheet most of the screen. The map then keeps
     its little room for the zone: the words laid over it are read out, and
     what went wrong is said in the sheet. */
  const tight = cover > 0 && window.innerHeight - cover < 280;
  const covered = tight || window.innerHeight - cover - keyboard < 200;

  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!naming) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [naming]);

  const save = async () => {
    const place = mapFailed ? here : middleRef.current;
    if (saving || !place) return;
    if (!name.trim()) {
      setNameMissing(true);
      setNaming(true);
      return;
    }
    setSaving(true);
    try {
      await addZone({
        name: name.trim(),
        lat: place.lat,
        lon: place.lon,
        radiusMeters: radiusM,
      });
      haptic("success");
      toast.success("Privacy zone added");
      onClose();
    } catch {
      haptic("error");
      toast.error("Couldn’t save privacy zone. Try again.");
    } finally {
      setSaving(false);
    }
  };

  let hint: ReactNode = null;
  if (here === undefined && !dragged) hint = "Finding where you are…";
  else if (!dragged)
    hint = here
      ? "Drag the map to move it"
      : "No location. Drag the map to place it";

  const problem =
    lost || mapFailed ? (
      <div
        role="alert"
        className="flex flex-col items-center gap-3 text-center"
      >
        <MapPinOff
          aria-hidden="true"
          className="size-8 text-muted-foreground"
        />
        <p className="text-base font-semibold">
          {mapFailed ? "The map couldn’t load" : "Couldn’t get your location"}
        </p>
        <p className="text-sm text-muted-foreground">
          {mapFailed
            ? here
              ? "You can still save a zone around where you are now."
              : "Check your connection, then open this again."
            : "Allow location for Tropos in your phone’s settings, then try again."}
        </p>
        {!mapFailed && (
          <Button
            variant="secondary"
            onClick={() => {
              setHere(undefined);
              setTries((n) => n + 1);
            }}
          >
            Try again
          </Button>
        )}
      </div>
    ) : null;

  return (
    <OverlayScreen
      labelledBy={titleId}
      onClose={onClose}
      leaving={!present}
      onLeft={onLeft}
      className="overflow-hidden"
    >
      <div
        className="absolute inset-x-0 top-0 bg-muted"
        style={
          {
            bottom: Math.max(0, cover + keyboard - UNDER),
            "--map-overlay-bottom": `${UNDER}px`,
          } as CSSProperties
        }
      >
        {at && !mapFailed && (
          <OptionalSummaryBoundary onFail={() => setMapFailed(true)}>
            <Suspense fallback={null}>
              <ZoneMap
                at={at}
                radiusM={radiusM}
                trace={trace}
                onMove={(middle) => {
                  middleRef.current = middle;
                  setShown(true);
                }}
                onDrag={() => setDragged(true)}
                onFail={() => setMapFailed(true)}
              />
            </Suspense>
          </OptionalSummaryBoundary>
        )}
        {problem && !tight && (
          <div className="absolute inset-0 flex items-center justify-center px-[32px] pb-[28px]">
            {problem}
          </div>
        )}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-background/80 to-transparent"
        />
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-[calc(var(--safe-top)+0.75rem)] z-10 flex items-center justify-between gap-[12px] pl-[calc(var(--safe-left)+16px)] pr-[calc(var(--safe-right)+16px)]">
        <MapDisc
          aria-label="Close"
          icon={X}
          onClick={onClose}
          className="pointer-events-auto shrink-0"
        />
        <p className="flex min-h-[38px] min-w-0 items-center gap-[8px] rounded-3xl bg-card px-[14px] py-1 text-xs font-semibold leading-snug chip-edge">
          <Lock aria-hidden="true" className="size-[16px] shrink-0" />
          <span className={tight ? "sr-only" : undefined}>
            Only you see this map
          </span>
        </p>
      </div>

      <div
        ref={sheetRef}
        className="sheet-surface absolute inset-x-0 z-10 rounded-t-3xl bg-background"
        // The keyboard lifts the sheet, which never passes the way out.
        style={{
          bottom: keyboard,
          maxHeight: `min(70svh, calc(100svh - ${keyboard}px - var(--safe-top) - 64px))`,
        }}
      >
        {hint && shown && !mapFailed && (
          <p
            role="status"
            className={
              covered
                ? "sr-only"
                : "pointer-events-none absolute bottom-full left-1/2 mb-3 w-max max-w-[calc(100%-96px)] -translate-x-1/2 rounded-3xl bg-card px-[14px] py-2 text-center text-xs font-medium chip-edge"
            }
          >
            {hint}
          </p>
        )}
        <div className="max-h-[inherit] overflow-y-auto pl-[calc(var(--safe-left)+16px)] pr-[calc(var(--safe-right)+16px)] pb-[calc(var(--safe-bottom)+1.25rem)] pt-5">
          {problem && tight && <div className="mb-6">{problem}</div>}
          <div className="flex items-center gap-2.5">
            <MapPin
              aria-hidden="true"
              className="size-[24px] shrink-0 text-muted-foreground"
            />
            <h2
              id={titleId}
              className={
                naming
                  ? "sr-only"
                  : "min-w-0 flex-1 text-h2 font-extrabold break-words"
              }
            >
              {name.trim() || "New zone"}
            </h2>
            {naming ? (
              <input
                ref={inputRef}
                type="text"
                aria-label="Privacy zone name"
                aria-invalid={nameMissing || undefined}
                aria-describedby={nameMissing ? errorId : undefined}
                value={name}
                placeholder="Zone name (e.g. Home)"
                enterKeyHint="done"
                autoComplete="off"
                maxLength={40}
                onChange={(e) => {
                  setNameMissing(false);
                  setName(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                onBlur={() => name.trim() && setNaming(false)}
                className="ds-input min-w-0 flex-1 text-base"
              />
            ) : (
              <IconButton
                aria-label="Rename the zone"
                variant="secondary"
                icon={<Pencil />}
                onClick={() => setNaming(true)}
                className="rounded-full"
              />
            )}
          </div>
          {nameMissing && (
            <p
              id={errorId}
              role="alert"
              className="mt-2 text-xs text-destructive-strong"
            >
              Enter a zone name
            </p>
          )}
          <p className="mt-3 text-base font-bold">Hide everything within</p>
          <SegmentedControl
            className="mt-2"
            layout="fill-wrap"
            ariaLabel="Hide everything within"
            value={radiusM}
            onChange={setRadiusM}
            options={ZONE_SIZES.map((value) => ({
              value: value as number,
              label: zoneSizeLabel(value),
            }))}
          />
          <div className="mt-4 space-y-3">
            <Fact icon={Route}>
              Any part of a run in the circle is removed, even if you’re just
              passing through.
            </Fact>
            <Fact icon={EyeOff}>
              It’s gone before the run is saved, so you won’t see it either.
              Your distance and time still count.
            </Fact>
          </div>
          <Button
            variant="neutral"
            size="lg"
            fullWidth
            className="mt-5"
            loading={saving}
            disabled={!placed || !isOnline}
            onClick={() => void save()}
          >
            <span>
              <InlineNumerals>{`Save ${zoneSizeLabel(radiusM)} zone`}</InlineNumerals>
            </span>
          </Button>
          {!isOnline && (
            <p className="mt-2 text-center text-xs text-muted-foreground">
              You’re offline. Connect to save a zone.
            </p>
          )}
        </div>
      </div>
    </OverlayScreen>
  );
}
