/**
 * The weekly league's one row on Together (owner, 24 December 2026): the
 * tier's badge, "Weekly league" and one line that is true today, opening
 * the league page. Firestore runs on the one fake (ADR-0009). The words of
 * each state are `league.test.ts`'s; here is what a person's row shows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
const H = vi.hoisted(() => ({ profile: {} as Record<string, unknown> }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ profile: H.profile }) }));

import LeagueRow from "../LeagueRow";
import {
  failNextFirestore,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";
import { localWeekKey } from "@/lib/dateHelpers";

const WEEK = localWeekKey(new Date());
const refreshRef = { current: null as (() => void) | null };

const row = () => screen.getByRole("link", { name: /^Weekly league/ });
const tier = () =>
  row().querySelector("[data-tier]")?.getAttribute("data-tier");

function renderRow() {
  return render(
    <MemoryRouter>
      <LeagueRow uid="me" refreshRef={refreshRef} />
    </MemoryRouter>
  );
}

beforeEach(() => {
  resetFirestore();
  H.profile = {};
});
afterEach(cleanup);

describe("Together's league row", () => {
  it("opens the league, and says what it starts at to someone not in it", async () => {
    renderRow();
    // The line's place is held while the league is read.
    expect(row()).toHaveAttribute("aria-busy", "true");
    await waitFor(() =>
      expect(row()).toHaveTextContent("Starts once 10 people have joined")
    );
    expect(row()).toHaveAttribute("href", "/league");
    expect(tier()).toBe("bronze");
  });

  it("wears your tier and says your place, and a refresh moves it", async () => {
    H.profile = { leagueOptIn: true };
    const standing = (points: number) => ({
      name: "x",
      tier: "gold",
      points,
      done: 1,
      planned: 3,
    });
    seedFirestore({
      "leagueStatus/current": { joined: 40, needed: 10, open: true },
      "leagueMembers/me": { tier: "gold", groupId: "g", weekKey: WEEK },
      "leagueGroups/g/standings/a": standing(80),
      "leagueGroups/g/standings/me": standing(50),
    });
    renderRow();
    await waitFor(() => expect(row()).toHaveTextContent(/2nd of 2.*left$/));
    expect(tier()).toBe("gold");
    seedFirestore({ "leagueGroups/g/standings/me": standing(100) });
    refreshRef.current?.();
    await waitFor(() => expect(row()).toHaveTextContent(/1st of 2.*left$/));
  });

  it("opens on the answer another screen has just had, then takes the new one", async () => {
    seedFirestore({
      "leagueStatus/current": { joined: 40, needed: 50, open: false },
    });
    const together = renderRow();
    await waitFor(() =>
      expect(row()).toHaveTextContent("Starts once 50 people have joined")
    );
    together.unmount();
    seedFirestore({
      "leagueStatus/current": { joined: 40, needed: 45, open: false },
    });
    renderRow();
    expect(row()).not.toHaveAttribute("aria-busy");
    expect(row()).toHaveTextContent("Starts once 50 people have joined");
    await waitFor(() =>
      expect(row()).toHaveTextContent("Starts once 45 people have joined")
    );
  });

  it("does not open one account on another's answer", async () => {
    renderRow().unmount();
    const mine = renderRow();
    await waitFor(() => expect(row()).not.toHaveAttribute("aria-busy"));
    mine.unmount();
    render(
      <MemoryRouter>
        <LeagueRow uid="someone-else" />
      </MemoryRouter>
    );
    expect(row()).toHaveAttribute("aria-busy", "true");
  });

  it("still opens the league when it could not be read", async () => {
    failNextFirestore("getDoc", { path: "leagueStatus/current" });
    renderRow();
    await waitFor(() => expect(row()).toHaveTextContent("Couldn’t load"));
    expect(row()).toHaveAttribute("href", "/league");
  });
});
