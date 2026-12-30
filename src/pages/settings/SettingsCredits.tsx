/**
 * Credits and licences (Settings > Support & legal): where the maps, the
 * hills, the food and the weather come from, and the open-source software
 * Tropos is built with, each with the notice its licence asks for.
 */
import { useRef, useState } from "react";
import SettingsSection from "@/components/settings/SettingsSection";
import {
  SettingsGroup,
  SettingsItem,
  SettingsRow,
} from "@/components/settings/SettingsList";
import { Button } from "@/components/ui/Button";
import DisclosureSummary from "@/components/ui/DisclosureSummary";
import {
  ELEVATION_CREDITS,
  FOOD_AND_WEATHER_CREDITS,
  MAP_CREDITS,
  type Credit,
} from "@/lib/credits";

/** The build writes it (`scripts/open-source-licences.ts`). */
const OPEN_SOURCE_URL = `${(import.meta.env.BASE_URL || "/").replace(/\/$/, "")}/legal/open-source.txt`;

function CreditRows({ credits }: { credits: readonly Credit[] }) {
  return credits.map(({ name, line, href }) => (
    <SettingsRow key={name} label={name} description={line} href={href} />
  ));
}

/** The file as paragraphs, so a screen reader can move through it: as one,
 *  it was a single stop of 115,000 characters. Two blank lines part one
 *  licence from the next. */
function Licences({ text }: { text: string }) {
  return (
    <div className="space-y-8 pb-3 text-xs text-muted-foreground [overflow-wrap:anywhere]">
      {text
        .trim()
        .split("\n\n\n")
        .map((licence, i) => (
          <div key={i} className="space-y-4">
            {licence.split("\n\n").map((paragraph, j) => (
              <p key={j} className="whitespace-pre-line">
                {paragraph}
              </p>
            ))}
          </div>
        ))}
    </div>
  );
}

/** Every package and its licence: over a hundred kilobytes that few people
 *  open, so it is read when they do. */
function OpenSource() {
  const list = useRef<HTMLDetailsElement>(null);
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const asked = useRef(false);

  const load = () => {
    if (asked.current) return;
    asked.current = true;
    setFailed(false);
    fetch(OPEN_SOURCE_URL)
      .then((res) => {
        // A file that is not there is answered with the app's own page.
        if (!res.ok || res.headers.get("content-type")?.includes("html"))
          throw new Error(`Licences: ${res.status}`);
        return res.text();
      })
      .then(setText, () => {
        asked.current = false;
        setFailed(true);
      });
  };

  const retry = () => {
    // The button goes while it loads. Without this the reader's place went
    // with it, back to the top of the page.
    list.current?.querySelector("summary")?.focus({ preventScroll: true });
    load();
  };

  return (
    <details
      ref={list}
      className="group"
      onToggle={(e) => e.currentTarget.open && load()}
    >
      <DisclosureSummary className="text-base font-semibold">
        Open-source licences
      </DisclosureSummary>
      {/* Always there, so what changes in it is read out. */}
      <p
        role="status"
        className={
          text === null && !failed
            ? "pb-3 text-xs text-muted-foreground"
            : "sr-only"
        }
      >
        {text !== null ? "Licences loaded" : failed ? "" : "Loading…"}
      </p>
      {failed && (
        <div role="alert" className="space-y-3 pb-3">
          <p className="text-sm">Couldn’t load the licences.</p>
          <Button variant="neutral" onClick={retry}>
            Try again
          </Button>
        </div>
      )}
      {text !== null && <Licences text={text} />}
    </details>
  );
}

export default function SettingsCredits() {
  return (
    <SettingsSection
      title="Credits and licences"
      backTo="/settings/support-legal"
      backLabel="Support & legal"
    >
      <SettingsGroup title="Maps">
        <CreditRows credits={MAP_CREDITS} />
        <SettingsItem>
          <p className="text-base font-semibold">Elevation</p>
          <p className="text-xs text-muted-foreground">
            The hills in a run’s 3D flyover. Mapzen put the data together, and
            AWS Open Data hosts it. It comes from:
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
            {ELEVATION_CREDITS.map((credit) => (
              <li key={credit}>{credit}</li>
            ))}
          </ul>
        </SettingsItem>
      </SettingsGroup>

      <SettingsGroup title="Food and weather">
        <CreditRows credits={FOOD_AND_WEATHER_CREDITS} />
      </SettingsGroup>

      <SettingsGroup title="Software">
        <SettingsItem className="py-0">
          <OpenSource />
        </SettingsItem>
      </SettingsGroup>
    </SettingsSection>
  );
}
