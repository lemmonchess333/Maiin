/**
 * Settings > Widgets names the widgets as the iPhone's gallery does, draws
 * them from Home's own figures, and never shows one account another's.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SettingsWidgets from "@/pages/settings/SettingsWidgets";
import type { HomeWidgetInput } from "@/lib/homeWidgetSnapshot";
import { localDateString } from "@/lib/dateHelpers";
import { groupText } from "@/test/localeGrouping";
import { rememberWidgetInput } from "@/lib/widgetPreview";

vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  useUid: () => "user-1",
}));

function homeFigures(uid: string): Omit<HomeWidgetInput, "nowMs"> {
  return {
    todayKey: localDateString(),
    uid,
    session: {
      type: "rest",
      restContext: {},
      lift: null,
      run: null,
      rest: null,
      next: null,
    },
    freeRunLine: null,
    planPosition: null,
    strip: [],
    week: { done: 1, of: 5 },
    hasPlan: true,
    freeRunner: false,
    raceGoal: null,
    distanceUnit: "km",
    streak: { days: 12, best: 20, loggedToday: true },
    food: { eaten: 700, target: 2400, protein: 62, proteinTarget: 140 },
    water: null,
  };
}

const open = () =>
  render(
    <MemoryRouter>
      <SettingsWidgets />
    </MemoryRouter>
  );

describe("Settings > Widgets", () => {
  afterEach(cleanup);

  it("draws the three from Home's figures", () => {
    rememberWidgetInput(homeFigures("user-1"));
    open();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("day streak")).toBeInTheDocument();
    expect(screen.getByText(groupText(1700))).toBeInTheDocument();
    expect(screen.getByText("Rest day")).toBeInTheDocument();
  });

  it("shows nobody else's day, and says where to get your own", () => {
    rememberWidgetInput(homeFigures("someone-else"));
    open();
    expect(screen.queryByText("12")).toBeNull();
    expect(screen.getAllByText(/^Open Home once/)).toHaveLength(3);
  });

  it("names each as the phone's widget gallery does", () => {
    // No figures of this account's: the drawn day says "Today" as well,
    // and the figures outlive a test, whichever ran before.
    rememberWidgetInput(homeFigures("someone-else"));
    open();
    const names = ["Today", "Streak", "Food"].map((file) => {
      const swift = readFileSync(
        `ios/App/LiveActivities/${file}Widget.swift`,
        "utf8"
      );
      return /configurationDisplayName\("([^"]+)"\)/.exec(swift)![1];
    });
    for (const name of names)
      expect(
        screen.getByText(name.replace("'", "’"), { exact: true })
      ).toBeInTheDocument();
  });
});
