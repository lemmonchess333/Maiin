/**
 * A tab stays mounted behind the others, and its effects run again each time
 * it comes back. What was on it stays while that happens. Social's Space
 * memberships are kept for a few minutes, unless this phone has changed one;
 * Home's weigh-ins are read again behind the ones shown, every time.
 */
import { Activity, type ReactElement } from "react";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deferReads,
  failNextFirestore,
  readsAt,
  resetFirestore,
  resumeReads,
  seedFirestore,
} from "@/test/firestoreHarness";
import { KEPT_READ_MS } from "@/lib/keptRead";
import type { UserProfile } from "@/lib/auth";
import {
  invalidateSpacesDirectory,
  useSpacesDirectory,
} from "@/features/spaces/useSpacesDirectory";
import { useHomeData } from "../useHomeData";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "a" } },
}));
vi.mock("@/lib/auth", () => ({ useUid: () => "a" }));

const WEIGHTS = "users/a/bodyweightLogs";
const RUNNERS = "spaces/runners/members/a";
/** Where the one query for every Space an account is in is logged. */
const MEMBERSHIPS = "members";
const USER = { uid: "a" };
const PROFILE = { weightKg: 75 } as UserProfile;
const TODAY = { key: "2026-09-14", protein: 0 };
const NO_RUNS: never[] = [];
const NO_WORKOUTS: never[] = [];

let home: ReturnType<typeof useHomeData>;
const homeLoading: boolean[] = [];
function Home({ unit = "kg" }: { unit?: "kg" | "lbs" }) {
  const data = useHomeData(
    USER,
    PROFILE,
    NO_WORKOUTS,
    unit,
    null,
    TODAY,
    NO_RUNS
  );
  // eslint-disable-next-line react-hooks/globals -- the test reads what was drawn
  home = data;
  homeLoading.push(data.loading);
  return null;
}
let spaces: ReturnType<typeof useSpacesDirectory>;
function Social() {
  // eslint-disable-next-line react-hooks/globals -- the test reads what was drawn
  spaces = useSpacesDirectory();
  return null;
}
const joined = () =>
  spaces.entries.find((entry) => entry.def.id === "runners")?.joined;

function openTab(tab: ReactElement) {
  let shown = tab;
  const at = (mode: "visible" | "hidden") => (
    <Activity mode={mode}>{shown}</Activity>
  );
  const view = render(at("visible"));
  return {
    leave: () => view.rerender(at("hidden")),
    comeBack: (as = tab) => {
      shown = as;
      view.rerender(at("visible"));
    },
  };
}

function weighIn(date: string, weight: number) {
  seedFirestore({
    [`${WEIGHTS}/${date}`]: { date, weight, source: "manual" },
  });
}

let now: number;
beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  homeLoading.length = 0;
  now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Home's weigh-ins", () => {
  async function openHome() {
    weighIn("2026-09-13", 80);
    const tab = openTab(<Home />);
    await waitFor(() => expect(home.lastWeightInfo?.kg).toBe(80));
    expect(readsAt(WEIGHTS)).toHaveLength(1);
    tab.leave();
    homeLoading.length = 0;
    return tab;
  }

  it("stay on the tile, with no placeholder, while they are read again", async () => {
    const tab = await openHome();
    await act(async () => tab.comeBack());
    expect(home.lastWeightInfo?.kg).toBe(80);
    expect(homeLoading).not.toContain(true);
  });

  it("show one made on another device at the next look", async () => {
    const tab = await openHome();
    weighIn("2026-09-14", 79);
    tab.comeBack();
    await waitFor(() => expect(home.lastWeightInfo?.kg).toBe(79));
    expect(homeLoading).not.toContain(true);
  });

  it("are asked for again after another question was left unanswered", async () => {
    const tab = await openHome();
    // Pounds, left before the read answers, then kilograms again.
    deferReads();
    tab.comeBack(<Home unit="lbs" />);
    expect(home.loading).toBe(true);
    tab.leave();
    resumeReads();
    tab.comeBack();
    await waitFor(() => expect(home.loading).toBe(false));
    expect(home.lastWeightInfo?.weight).toBe("80.0");
  });

  it("are read again after a read that failed", async () => {
    weighIn("2026-09-13", 80);
    failNextFirestore("getDocs", { path: WEIGHTS });
    const tab = openTab(<Home />);
    await waitFor(() => expect(home.loading).toBe(false));
    expect(home.lastWeightInfo?.kg).toBe(75);
    tab.leave();
    tab.comeBack();
    await waitFor(() => expect(home.lastWeightInfo?.kg).toBe(80));
  });
});

describe("Social's Space memberships", () => {
  async function openSocial() {
    seedFirestore({ [RUNNERS]: { uid: "a" } });
    const tab = openTab(<Social />);
    await waitFor(() => expect(joined()).toBe(true));
    expect(readsAt(MEMBERSHIPS)).toHaveLength(1);
    tab.leave();
    return tab;
  }

  it("are not read again on the way back a moment later", async () => {
    const tab = await openSocial();
    await act(async () => tab.comeBack());
    expect(joined()).toBe(true);
    expect(spaces.ready).toBe(true);
    expect(readsAt(MEMBERSHIPS)).toHaveLength(1);
  });

  it("are read again once they are old", async () => {
    const tab = await openSocial();
    now += KEPT_READ_MS;
    tab.comeBack();
    await waitFor(() => expect(readsAt(MEMBERSHIPS)).toHaveLength(2));
  });

  it("are read again after a join or a leave made on another page", async () => {
    const tab = await openSocial();
    invalidateSpacesDirectory("a", "runners");
    tab.comeBack();
    await waitFor(() => expect(readsAt(MEMBERSHIPS)).toHaveLength(2));
    await waitFor(() => expect(joined()).toBe(true));
  });

  it("are read again after a read that failed", async () => {
    seedFirestore({ [RUNNERS]: { uid: "a" } });
    failNextFirestore("getDocs", { path: MEMBERSHIPS });
    const tab = openTab(<Social />);
    await waitFor(() => expect(spaces.ready).toBe(true));
    expect(joined()).toBe(false);
    tab.leave();
    tab.comeBack();
    await waitFor(() => expect(joined()).toBe(true));
  });
});
