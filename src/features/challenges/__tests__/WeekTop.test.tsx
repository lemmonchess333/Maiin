/**
 * This week above the league holds the height it last had while the
 * challenges are read, so the league and Circles under it stay where they
 * are when the joined challenges' rows land.
 *
 * jsdom lays nothing out: a remembered height is put where the phone
 * keeps it, and a drawn box is given its height by hand.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { __resetRememberedHeightsForTests } from "@/hooks/useRememberedHeight";
import WeekTop, { WEEK_TOP_HEIGHT, WEEKLY_CARD_HEIGHT } from "../WeekTop";

/** A height as the phone keeps it for an account, at this screen. */
const remember = (name: string, uid: string, height: number) =>
  localStorage.setItem(
    `tropos.height.${name}:${uid}`,
    JSON.stringify({ height, width: window.innerWidth, text: 16 })
  );

const box = () => screen.getByTestId("weekly").parentElement as HTMLElement;
const rows = () => screen.queryByTestId("joined-challenges-loading");

function top(loading: boolean, uid: string | null = "me") {
  return render(
    <WeekTop uid={uid} loading={loading} weekly={<div data-testid="weekly" />}>
      {!loading && <ul aria-label="Your challenges" />}
    </WeekTop>
  );
}

const realOffsetHeight = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "offsetHeight"
);
/** Every element drawn from here on is `height` px tall. */
const layOutAt = (height: number) =>
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => height,
  });

afterEach(() => {
  cleanup();
  __resetRememberedHeightsForTests();
  localStorage.clear();
  if (realOffsetHeight)
    Object.defineProperty(
      HTMLElement.prototype,
      "offsetHeight",
      realOffsetHeight
    );
});

describe("WeekTop", () => {
  it("holds the height it last had while the challenges are read", () => {
    remember(WEEK_TOP_HEIGHT, "me", 420);
    remember(WEEKLY_CARD_HEIGHT, "me", 268);
    top(true);
    expect(box().style.minHeight).toBe("420px");
    // The rows' room under the weekly card, as one block.
    expect(rows()).toBeInTheDocument();
    expect(rows()?.previousElementSibling).toBe(screen.getByTestId("weekly"));
  });

  it("lets go once they are read: the rows are their own height", () => {
    remember(WEEK_TOP_HEIGHT, "me", 420);
    remember(WEEKLY_CARD_HEIGHT, "me", 268);
    top(false);
    expect(box().style.minHeight).toBe("");
    expect(rows()).toBeNull();
    expect(
      screen.getByRole("list", { name: "Your challenges" })
    ).toBeInTheDocument();
  });

  it("holds no rows for someone who had none under the weekly card", () => {
    remember(WEEK_TOP_HEIGHT, "me", 268);
    remember(WEEKLY_CARD_HEIGHT, "me", 268);
    top(true);
    expect(box().style.minHeight).toBe("268px");
    expect(rows()).toBeNull();
  });

  it("is the weekly placeholder alone the first time", () => {
    top(true);
    expect(box().style.minHeight).toBe("");
    expect(rows()).toBeNull();
  });

  it("holds nothing for another account on the phone", () => {
    remember(WEEK_TOP_HEIGHT, "someone-else", 420);
    remember(WEEKLY_CARD_HEIGHT, "someone-else", 268);
    top(true);
    expect(box().style.minHeight).toBe("");
    expect(rows()).toBeNull();
  });

  it("remembers the box as it is drawn once the challenges are read", () => {
    layOutAt(388);
    top(false).unmount();
    top(true);
    expect(box().style.minHeight).toBe("388px");
  });

  it("does not remember its own placeholder", () => {
    layOutAt(268);
    top(true).unmount();
    top(true);
    expect(box().style.minHeight).toBe("");
  });

  it("remembers nothing signed out", () => {
    layOutAt(388);
    top(false, null).unmount();
    top(true, null);
    expect(box().style.minHeight).toBe("");
    expect(localStorage.length).toBe(0);
  });
});
