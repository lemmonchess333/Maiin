import { useEffect, useState } from "react";
import { ChevronRight, Lock, Plus } from "lucide-react";
import BottomSheet from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import Select from "@/components/ui/Select";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { AccountChangedError } from "@/lib/accountCall";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatDayMonthYear } from "@/utils/formatters";
import { toast } from "@/lib/toast";
import {
  commitMeasurement,
  MeasurementConflict,
  parseTape,
  readMeasurements,
  sites,
  tapeDelta,
  tapeText,
  type Measurement,
  type Site,
  type TapeUnit,
} from "@/lib/bodyMeasurements";
import TapeFigure from "./TapeFigure";

const help = {
  Chest:
    "Wrap the tape around the fullest part of your chest, keeping it level across your back.",
  Waist:
    "Measure halfway between your lowest rib and the top of your hip. Keep the tape level.",
  Hips: "Keep your feet together and measure around the widest part of your hips.",
};
const day = (date: string) => formatDayMonthYear(parseLocalDate(date));
const privacy =
  "Tropos saves these measurements in your account to compare dates across your devices. Other members can’t see them. Delete a day here at any time.";

type Pair = { start?: Measurement; end?: Measurement };
function TapeCard({
  start,
  end,
  unit,
  focus,
  onSelect,
}: Pair & {
  unit: TapeUnit;
  focus?: Site;
  onSelect: (site: Site) => void;
}) {
  return (
    <div
      className="@container relative isolate overflow-hidden rounded-2xl bg-card surface-flat"
      style={{
        backgroundImage:
          "radial-gradient(ellipse 54% 85% at 22% 55%,hsl(var(--teal) / .2),transparent 88%)",
      }}
    >
      <TapeFigure focus={focus} />
      <div className="ml-[50%] @max-[15rem]:ml-3 mr-3 grid auto-rows-fr divide-y divide-border">
        {sites.map((site) => {
          const current = end?.cm[site];
          const delta = tapeDelta(start?.cm[site], current, unit);
          const reading = tapeText(current, unit);
          return (
            <Button
              key={site}
              variant="ghost"
              onClick={() => onSelect(site)}
              className="flex min-h-14 justify-start gap-1 rounded-none px-0 py-2 text-left font-normal hover:bg-transparent"
            >
              <span className="flex flex-wrap flex-1 min-w-0 items-center justify-between gap-x-1">
                <span
                  className={
                    focus === site ? "font-bold" : "text-muted-foreground"
                  }
                >
                  {site}
                </span>
                <span
                  className={
                    start
                      ? "font-semibold text-teal w-full"
                      : "font-semibold text-base font-mono tabular-nums"
                  }
                >
                  {start ? (
                    delta === "0" ? (
                      "No change"
                    ) : delta === "—" ? (
                      "—"
                    ) : (
                      delta + " " + unit
                    )
                  ) : reading ? (
                    <>
                      {reading}{" "}
                      <span className="text-sm font-sans">{unit}</span>
                    </>
                  ) : (
                    "—"
                  )}
                </span>
              </span>
              <ChevronRight
                aria-hidden
                className="size-4 shrink-0 text-muted-foreground"
              />
            </Button>
          );
        })}
      </div>
    </div>
  );
}

function MeasurementSummary({
  days,
  since,
  unit,
  initial,
  onEdit,
}: {
  days: Measurement[];
  since: string;
  unit: TapeUnit;
  initial?: Site;
  onEdit: (entry: Measurement) => void;
}) {
  const inRange = days.filter((entry) => entry.date >= since);
  const [focus, setFocus] = useState(initial);
  const [startDate, setStartDate] = useState(
    (inRange.length >= 2 ? inRange : days).at(-1)?.date
  );
  const [endDate, setEndDate] = useState(days[0]?.date);
  const end = days.find((entry) => entry.date === endDate);
  const start =
    days.length >= 2
      ? days.find((entry) => entry.date === startDate)
      : undefined;
  const select = (
    label: string,
    item: Measurement,
    options: Measurement[],
    set: (date: string) => void
  ) => (
    <label className="min-w-0 flex-1 space-y-1 text-sm text-muted-foreground">
      {label}
      <Select value={item.date} onChange={(e) => set(e.target.value)}>
        {options.map((row) => (
          <option key={row.date} value={row.date}>
            {day(row.date)}
          </option>
        ))}
      </Select>
    </label>
  );

  return (
    <>
      <TapeCard
        start={start}
        end={end}
        unit={unit}
        focus={focus}
        onSelect={setFocus}
      />
      {focus && (
        <p className="text-sm" aria-live="polite">
          <b>{focus}</b> · {help[focus]}
        </p>
      )}
      {start && end ? (
        <>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.5rem),1fr))] gap-2">
            {select(
              "Start",
              start,
              days.filter((row) => row.date < end.date),
              setStartDate
            )}
            {select(
              "End",
              end,
              days.filter((row) => row.date > start.date),
              setEndDate
            )}
          </div>
          {start.date < since && (
            <p className="text-sm text-muted-foreground">
              The comparison includes a day before this period.
            </p>
          )}
          <div className="overflow-x-auto rounded-2xl bg-card surface-flat">
            <table
              className="w-full text-sm text-right font-mono tabular-nums [&_th]:font-sans [&_th]:py-3 [&_td]:py-3 [&_th]:px-2 [&_td]:px-2"
              aria-label="Measurement changes"
            >
              <thead className="text-muted-foreground">
                <tr>
                  <th className="text-left">{unit}</th>
                  <th>Start</th>
                  <th>End</th>
                  <th>Change</th>
                </tr>
              </thead>
              <tbody>
                {sites.map((site) => (
                  <tr
                    key={site}
                    className={
                      focus === site
                        ? "border-t border-border text-teal font-semibold"
                        : "border-t border-border"
                    }
                  >
                    <th scope="row" className="text-left">
                      {site}
                    </th>
                    <td>{tapeText(start.cm[site], unit) || "—"}</td>
                    <td>{tapeText(end.cm[site], unit) || "—"}</td>
                    <td>{tapeDelta(start.cm[site], end.cm[site], unit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        end && (
          <p className="text-sm text-muted-foreground">
            Measured {day(end.date)}. Add another day to compare.
          </p>
        )
      )}
      {end && (
        <>
          <div className="flex flex-wrap gap-2">
            {start && (
              <Button
                variant="secondary"
                className="grow"
                onClick={() => onEdit(start)}
              >
                Edit start
              </Button>
            )}
            <Button
              variant="secondary"
              className="grow"
              onClick={() => onEdit(end)}
            >
              {start ? "Edit end" : "Edit measurements"}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            <Lock aria-hidden className="inline size-4" /> Never shown to other
            members.
          </p>
        </>
      )}
    </>
  );
}

type Mode =
  | { view: "compare"; site?: Site }
  | { view: "edit"; entry?: Measurement; site?: Site };

function MeasurementEditor({
  uid,
  unit,
  days,
  entry,
  site,
  onDone,
  onEdit,
  reload,
  busy,
  setBusy,
}: {
  uid: string;
  unit: TapeUnit;
  days: Measurement[];
  entry?: Measurement;
  site?: Site;
  onDone: (date: string, next: Measurement | null) => void;
  onEdit: (record: Measurement) => void;
  reload: () => void;
  busy: boolean;
  setBusy: (pending: boolean) => void;
}) {
  const today = useLocalDateKey();
  const [date, setDate] = useState(entry?.date ?? today);
  const [fields, setFields] = useState(() => ({
    Chest: tapeText(entry?.cm.Chest, unit),
    Waist: tapeText(entry?.cm.Waist, unit),
    Hips: tapeText(entry?.cm.Hips, unit),
  }));
  const [focus, setFocus] = useState(site);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<"failed" | "conflict" | null>(null);
  const [agreed, setAgreed] = useState(false);
  const existing = !entry && days.find((row) => row.date === date);
  const cm = parseTape(fields, unit, entry?.cm);
  const valid = cm && date && date <= today && !existing && agreed;
  async function submit(remove: boolean) {
    if (busy || (remove ? !entry : !valid || error === "conflict")) return;
    setConfirm(false);
    setBusy(true);
    setError(null);
    try {
      const next = await commitMeasurement(
        uid,
        date,
        entry ?? null,
        remove ? null : { cm: cm!, agreed }
      );
      onDone(date, next);
    } catch (e) {
      // Nothing to say to whoever is signed in now.
      if (e instanceof AccountChangedError) return;
      setError(e instanceof MeasurementConflict ? "conflict" : "failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(false);
      }}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        <label className="block text-sm">
          Measurement date
          <input
            type="date"
            value={date}
            max={today}
            className="ds-input w-full min-w-0"
            disabled={!!entry}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </label>
        {existing && (
          <Button
            fullWidth
            variant="secondary"
            onClick={() => onEdit(existing)}
          >
            Edit existing measurements for {day(date)}
          </Button>
        )}
        <p className="text-sm text-muted-foreground">
          Enter at least one measurement in {unit}. Leave any others blank.
        </p>
        {sites.map((key) => (
          <label
            key={key}
            className="grid grid-cols-2 gap-2 items-center font-medium"
          >
            {key} ({unit})
            <input
              className="ds-input w-full min-w-0"
              inputMode="decimal"
              autoComplete="off"
              value={fields[key]}
              onFocus={() => setFocus(key)}
              onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
            />
          </label>
        ))}
        {focus && (
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {help[focus]}
          </p>
        )}
        {!cm && Object.values(fields).some(Boolean) && (
          <p role="alert">
            Check each length. Use a positive number with up to one decimal
            place.
          </p>
        )}
        <p className="text-sm text-muted-foreground">{privacy}</p>
        <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
          <input
            type="checkbox"
            className="size-5 shrink-0"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
          />
          I agree to save these measurements.
        </label>
      </fieldset>
      {error === "failed" && (
        <p role="alert">
          Couldn’t confirm the change. Check your connection and try again.
        </p>
      )}
      {error === "conflict" && (
        <div role="alert">
          <p>
            This day changed on another device. Reload before editing again.
          </p>
          <Button variant="secondary" onClick={reload}>
            Reload measurements
          </Button>
        </div>
      )}
      <Button
        variant="neutral"
        type="submit"
        fullWidth
        loading={busy}
        disabled={!valid || error === "conflict"}
      >
        Save measurements
      </Button>
      {entry && (
        <Button
          variant="destructive-tinted"
          fullWidth
          disabled={busy}
          onClick={() => setConfirm(true)}
        >
          Delete this day
        </Button>
      )}
      <ConfirmDialog
        overSheet
        open={confirm}
        title="Delete measurements?"
        description={`This removes your measurements for ${day(date)} from your account. Your weigh-ins and photos stay.`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirm(false)}
        onConfirm={() => void submit(true)}
      />
    </form>
  );
}

export default function BodyMeasurements({
  uid,
  since,
  unit,
}: {
  uid: string;
  since: string;
  unit: TapeUnit;
}) {
  const [days, setDays] = useState<Measurement[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [mode, setMode] = useState<Mode | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    readMeasurements(uid).then(
      (data) => {
        if (live) setDays(data);
      },
      () => {
        if (live) setFailed(true);
      }
    );
    return () => {
      live = false;
    };
  }, [uid, attempt]);
  const reload = () => {
    setMode(null);
    setDays(null);
    setFailed(false);
    retry(attempt + 1);
  };
  const edit = (entry?: Measurement) => setMode({ view: "edit", entry });
  const select = (site?: Site) =>
    setMode(days?.length ? { view: "compare", site } : { view: "edit", site });
  const end = days?.[0];
  return (
    <div className="space-y-2 pt-2">
      <div className="flex flex-wrap justify-between items-center">
        <h2 className="text-h2 font-extrabold">Measurements</h2>
        {end && (
          <Button
            variant="ghost"
            className="px-1 text-sm"
            leftIcon={<Lock aria-hidden className="size-4" />}
            onClick={() => select()}
          >
            {days && days.length > 1 ? "Compare" : "Details"}
          </Button>
        )}
      </div>
      {failed ? (
        <div role="alert">
          <p>Couldn’t load your measurements. Check your connection.</p>
          <Button variant="secondary" onClick={reload}>
            Try again
          </Button>
        </div>
      ) : !days ? (
        <div
          role="status"
          className="h-44 rounded-2xl bg-card motion-safe:animate-pulse"
        >
          <span className="sr-only">Loading measurements</span>
        </div>
      ) : (
        <>
          <TapeCard end={end} unit={unit} onSelect={select} />
          <div className="flex flex-wrap justify-between items-center gap-x-2">
            <span className="text-xs text-muted-foreground">
              {end
                ? "Last measured " + day(end.date)
                : "Private to your account"}
            </span>
            <Button
              variant="ghost"
              className="text-sm px-1"
              leftIcon={<Plus className="size-4" aria-hidden />}
              onClick={() => edit()}
            >
              {end ? "Add day" : "Add measurements"}
            </Button>
          </div>
          <BottomSheet
            open={!!mode}
            dismissible={!busy}
            onOpenChange={(open) => {
              if (!open) setMode(null);
            }}
            title={
              mode?.view === "edit"
                ? mode.entry
                  ? "Edit measurements"
                  : "Add measurements"
                : "Measurements"
            }
          >
            <div className="space-y-4 overflow-y-auto p-4">
              {mode?.view === "compare" && (
                <MeasurementSummary
                  days={days}
                  since={since}
                  initial={mode.site}
                  unit={unit}
                  onEdit={edit}
                />
              )}
              {mode?.view === "edit" && (
                <MeasurementEditor
                  key={mode.entry?.date ?? "new"}
                  uid={uid}
                  days={days}
                  entry={mode.entry}
                  unit={unit}
                  site={mode.site}
                  reload={reload}
                  busy={busy}
                  setBusy={setBusy}
                  onEdit={edit}
                  onDone={(date, next) => {
                    setDays((rows) =>
                      [
                        ...(next ? [next] : []),
                        ...(rows ?? []).filter((row) => row.date !== date),
                      ].sort((a, b) => b.date.localeCompare(a.date))
                    );
                    setMode(null);
                    toast.success(
                      next ? "Measurements saved" : "Measurements deleted"
                    );
                  }}
                />
              )}
              {mode?.view === "compare" && (
                <Button
                  variant="neutral"
                  fullWidth
                  onClick={() => setMode(null)}
                >
                  Done
                </Button>
              )}
            </div>
          </BottomSheet>
        </>
      )}
    </div>
  );
}
