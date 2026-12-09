/**
 * Together before its code arrives.
 *
 * The page's cards are a lazy chunk, and until it lands Together draws its
 * own placeholders: This week, the league and the Circles. They are the
 * heights the cards last had for the account, the same the cards' own
 * loading shapes take, so neither the code arriving nor the reads landing
 * moves the league, the Circles or Discover.
 *
 * The chunk never arrives here, so the fallback stays on screen. jsdom
 * lays nothing out: the heights are put where the phone keeps them.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
const h = vi.hoisted(() => ({
  profile: { displayName: "Me" } as Record<string, unknown>,
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { uid: "me" }, profile: h.profile }),
  useUid: () => "me",
}));
vi.mock("@/lib/lazyRetry", async () => {
  const { lazy } = await import("react");
  return { lazyRetry: () => lazy(() => new Promise<never>(() => {})) };
});
vi.mock("@/features/spaces/RaceHero", () => ({ default: () => null }));

import CommunityView from "../CommunityView";
import { __resetRememberedHeightsForTests } from "@/hooks/useRememberedHeight";

const remember = (name: string, height: number) =>
  localStorage.setItem(
    `tropos.height.${name}:me`,
    JSON.stringify({ height, width: window.innerWidth, text: 16 })
  );
const open = () =>
  render(
    <MemoryRouter>
      <CommunityView active uid="me" refreshRef={{ current: null }} />
    </MemoryRouter>
  );
const weekly = () => screen.getByTestId("weekly-challenge-loading");
const league = () => screen.getByTestId("league-card-loading");

afterEach(() => {
  cleanup();
  __resetRememberedHeightsForTests();
  localStorage.clear();
  h.profile = { displayName: "Me" };
});

describe("Together before its code arrives", () => {
  it("holds This week, the league and the Circles at the heights they last had", () => {
    remember("together-week", 420);
    remember("together-weekly", 268);
    remember("league-card", 286);
    remember("together-circles", 213);
    open();
    expect(weekly().style.height).toBe("268px");
    expect((weekly().parentElement as HTMLElement).style.minHeight).toBe(
      "420px"
    );
    expect(screen.getByTestId("joined-challenges-loading")).toBeInTheDocument();
    // Not in the league: the card's own words, at least as tall as it was.
    expect(league().style.minHeight).toBe("286px");
    expect(league()).toHaveTextContent("Weekly leagues");
    expect(screen.getByTestId("circles-card-held").style.height).toBe("213px");
  });

  it("holds the league at exactly its height for someone in it", () => {
    h.profile = { displayName: "Me", leagueOptIn: true };
    remember("league-card", 96);
    open();
    expect(league().style.height).toBe("96px");
    expect(league().textContent?.trim()).toBe("");
  });

  it("is each placeholder's own height the first time", () => {
    open();
    expect(weekly().style.height).toBe("");
    expect((weekly().parentElement as HTMLElement).style.minHeight).toBe("");
    expect(screen.queryByTestId("joined-challenges-loading")).toBeNull();
    expect(league().style.minHeight).toBe("");
    expect(screen.queryByTestId("circles-card-held")).toBeNull();
    expect(
      document.querySelector('[data-skeleton="circles-card"]')
    ).not.toBeNull();
  });
});
