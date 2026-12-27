import type { ReactNode } from "react";
import { Bar, PageContentSkeleton } from "@/components/LoadingSkeleton";
import { useAuth } from "@/lib/auth";
import { noCountedSessionYet } from "@/lib/noCountedSession";
import { rememberedTrainCard } from "@/lib/trainCardMemory";
import { cn } from "@/lib/utils";

/* The pages a tap pushes over a tab. They used to wait in the tab's own
   shape: a Settings section showed the Settings list with its photo, and an
   exercise's history showed Progress. Each of these has the lines the real
   page has, where it has them. Sizes are px, as those pages' are. */

function Page({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      aria-label="Loading"
      data-skeleton="pushed-page"
      className="space-y-[16px]"
    >
      {children}
    </div>
  );
}

/** "‹ Settings", and the page's title and line under it. */
function BackAndTitle({ line = true }: { line?: boolean }) {
  return (
    <>
      <div className="flex h-[44px] items-center">
        <Bar className="h-[16px] w-[76px]" />
      </div>
      <div className="space-y-[8px]">
        <Bar className="h-[32px] w-[190px]" />
        {line && <Bar className="h-[16px] w-[230px]" />}
      </div>
    </>
  );
}

function PlainCard({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-2xl bg-card p-[16px] surface-flat">{children}</div>
  );
}

/** Rows in a card: a name, its line, and the control at the end. `disc` is
 *  a Settings row: its round icon, 68px tall. */
function Rows({
  count,
  picture,
  disc,
}: {
  count: number;
  picture?: boolean;
  disc?: boolean;
}) {
  return (
    <div className="rounded-2xl bg-card px-[16px] surface-flat">
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className={cn(
            "row-divider flex items-center gap-[12px] [--row-end:0px]",
            disc ? "h-[68px]" : "py-[16px]"
          )}
        >
          {disc && <Bar className="size-[40px] shrink-0 rounded-full" />}
          {picture && <Bar className="size-[44px] shrink-0 rounded-xl" />}
          <div className="min-w-0 flex-1 space-y-[8px]">
            <Bar className="h-[16px] w-3/5" />
            <Bar className="h-[12px] w-2/5" />
          </div>
          {!picture && <Bar className="h-[28px] w-[64px] rounded-full" />}
        </div>
      ))}
    </div>
  );
}

function Figures({ count }: { count: number }) {
  return (
    <div
      className="grid gap-[12px]"
      style={{ gridTemplateColumns: `repeat(${count}, 1fr)` }}
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="space-y-[6px]">
          <Bar className="h-[24px] w-3/5" />
          <Bar className="h-[12px] w-4/5" />
        </div>
      ))}
    </div>
  );
}

/** One page of Settings: the round way back, the title, then groups of rows
 *  24px apart, each 8px under its heading (`SettingsSection`). */
const SettingsSection = () => (
  <div
    role="status"
    aria-label="Loading"
    data-skeleton="pushed-page"
    className="space-y-[24px]"
  >
    <Bar className="-mt-[4px] size-[44px] rounded-full" />
    <Bar className="h-[40px] w-[190px]" />
    <div className="space-y-[8px]">
      <Bar className="h-[26px] w-[110px]" />
      <Rows count={4} disc />
    </div>
    <div className="space-y-[8px]">
      <Bar className="h-[26px] w-[140px]" />
      <Rows count={3} disc />
    </div>
  </div>
);

const PlanPage = () => (
  <Page>
    <BackAndTitle />
    <PlainCard>
      <div className="space-y-[12px]">
        <Bar className="h-[14px] w-[80px]" />
        <Bar className="h-[24px] w-[110px]" />
        <Bar className="h-[14px] w-[150px]" />
        <Bar className="h-[48px] w-full rounded-full" />
      </div>
    </PlainCard>
    <Bar className="h-[20px] w-[140px]" />
    <Rows count={5} picture />
  </Page>
);

const SessionList = () => (
  <Page>
    <BackAndTitle line={false} />
    <Bar className="h-[36px] w-full rounded-full" />
    <Rows count={7} picture />
  </Page>
);

/** One exercise: its three figures, its bests, its chart. */
const ExercisePage = () => (
  <Page>
    <div className="flex h-[56px] items-center gap-[12px]">
      <Bar className="size-[44px] rounded-full" />
      <Bar className="h-[28px] w-[170px]" />
    </div>
    <Bar className="h-[44px] w-full rounded-full" />
    <Figures count={3} />
    <PlainCard>
      <Bar className="h-[100px] w-full" />
    </PlainCard>
    <PlainCard>
      <Bar className="h-[240px] w-full" />
    </PlainCard>
  </Page>
);

const WorkoutPage = () => (
  <Page>
    <BackAndTitle />
    <Figures count={3} />
    <PlainCard>
      <Bar className="h-[340px] w-full" />
    </PlainCard>
    <Rows count={3} />
  </Page>
);

/** One run: the map, how far, and the figures under it. */
const RunPage = () => (
  <Page>
    {/* The map runs to the screen's edges, as the page's does. */}
    <Bar className="-mx-[16px] -mt-6 h-[352px] rounded-none sm:-mt-7 md:rounded-2xl" />
    <div className="space-y-[8px]">
      <Bar className="h-[14px] w-[80px]" />
      <Bar className="h-[44px] w-[140px]" />
    </div>
    <PlainCard>
      <div className="space-y-[20px]">
        <Figures count={2} />
        <Figures count={2} />
      </div>
    </PlainCard>
  </Page>
);

/** Your routes: a wall of squares, three across. */
const RoutesPage = () => (
  <Page>
    <BackAndTitle line={false} />
    <Bar className="h-[14px] w-[150px]" />
    <div className="grid grid-cols-3 gap-[8px]">
      {Array.from({ length: 9 }, (_, i) => (
        <Bar key={i} className="h-[150px] rounded-2xl" />
      ))}
    </div>
  </Page>
);

/** A Space: its photograph from the top of the screen, and what is under
 *  it. A grey block, never the photograph's own dark. */
const SpacePage = () => (
  <Page>
    <Bar className="-mx-[16px] -mt-6 h-[390px] rounded-none sm:-mt-7 md:rounded-3xl" />
    <Bar className="h-[16px] w-3/5" />
    <Bar className="h-[20px] w-[130px]" />
    <Bar className="h-[52px] w-full rounded-full" />
    <Rows count={2} picture />
  </Page>
);

/** A person: who they are, their week, their sessions. */
const PersonPage = () => (
  <Page>
    <div className="flex h-[44px] items-center">
      <Bar className="h-[16px] w-[56px]" />
    </div>
    <PlainCard>
      <div className="space-y-[12px]">
        <div className="flex items-center gap-[16px]">
          <Bar className="size-[74px] shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-[10px]">
            <Bar className="h-[24px] w-3/5" />
            <Bar className="h-[16px] w-4/5" />
          </div>
        </div>
        <Bar className="h-[44px] w-full rounded-full" />
      </div>
    </PlainCard>
    <PlainCard>
      <Figures count={3} />
    </PlainCard>
    <Bar className="h-[20px] w-[140px]" />
    <Rows count={2} picture />
  </Page>
);

const PUSHED: [RegExp, () => ReactNode][] = [
  [/^\/settings\/[^/]+/, SettingsSection],
  [/^\/program\/plan/, PlanPage],
  [/^\/(history|program)\/exercise\//, ExercisePage],
  [/^\/history\/sessions/, SessionList],
  [/^\/history\/routes/, RoutesPage],
  [/^\/workout\/[^/]+/, WorkoutPage],
  [/^\/run\/[^/]+/, RunPage],
  [/^\/space\/[^/]+/, SpacePage],
  [/^\/user\/[^/]+/, PersonPage],
];

/**
 * The placeholder a route shows while its page's code is fetched, in the
 * shape that page will have for this account.
 *
 * A page pushed over a tab has its own shape above. For a tab,
 * `PageContentSkeleton` picks the shape from the address and knows
 * nothing of the account, so a light test or chunk that draws a skeleton
 * pulls in no auth. This reads the profile for it: Progress on an account
 * with no counted session waits in its first-week card's shape, so the
 * placeholder and the page that replaces it are the same height, and
 * Train's card is as tall as the one today opens on. It is
 * mounted only while a page is on its way, so reading the profile here
 * costs the layout no redraw when the profile changes.
 */
export default function RoutePlaceholder({ pathname }: { pathname: string }) {
  const { profile } = useAuth();
  const Pushed = PUSHED.find(([address]) => address.test(pathname))?.[1];
  if (Pushed) return <Pushed />;
  return (
    <PageContentSkeleton
      pathname={pathname}
      progressDayOne={noCountedSessionYet(profile)}
      trainTallCard={
        rememberedTrainCard(profile, new Date().getDay()) === "tall"
      }
    />
  );
}
