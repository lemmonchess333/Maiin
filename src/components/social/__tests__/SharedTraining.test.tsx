/**
 * A profile's twelve weeks of shared training. What each week holds is
 * `sharedWeeks`' own suite; this is choosing a week, and what the card says
 * when there is nothing to choose.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

const units = vi.hoisted(() => ({ distance: "km", lift: "kg" }));
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => units.distance,
}));
vi.mock("@/hooks/useLiftUnit", () => ({ useLiftUnit: () => units.lift }));

import { activityToFeedItem } from "@/lib/activityFeedItem";
import { addLocalDays, startOfLocalWeek } from "@/lib/dateHelpers";
import { groupText } from "@/test/localeGrouping";
import SharedTraining from "../SharedTraining";

/** A minute into the Monday `weeksAgo` before this one, and `days` on. */
const at = (weeksAgo: number, days = 0) =>
  addLocalDays(startOfLocalWeek(new Date()), days - weeksAgo * 7).getTime() +
  60_000;
const run = (id: string, createdAt: number, distance = 5000) =>
  activityToFeedItem(id, { authorId: "a", type: "run", createdAt, distance });
const lift = (id: string, createdAt: number, totalVolume = 6420) =>
  activityToFeedItem(id, {
    authorId: "a",
    type: "workout",
    workoutName: "Push A",
    createdAt,
    totalVolume,
  });

type Props = Parameters<typeof SharedTraining>[0];
function draw(props: Partial<Props> = {}) {
  return render(
    <MemoryRouter>
      <SharedTraining
        posts={[]}
        loading={false}
        failed={false}
        onRetry={() => {}}
        from="/user/a"
        {...props}
      />
    </MemoryRouter>
  );
}
const figure = (label: string) =>
  screen.getByText(label).previousElementSibling?.textContent;
const back = () =>
  fireEvent.click(screen.getByRole("button", { name: "Week before" }));

describe("SharedTraining", () => {
  it("opens on this week and steps back through the others, figures and rows with it", () => {
    draw({
      posts: [
        run("now", at(0)),
        lift("then", at(1)),
        run("then-too", at(1, 2), 12300),
      ],
    });
    expect(screen.getByRole("button", { name: "Week after" })).toBeDisabled();
    expect(figure("session")).toBe("1");
    expect(figure("km run")).toBe("5.0");
    expect(figure("kg lifted")).toBe("0");
    back();
    expect(figure("sessions")).toBe("2");
    expect(figure("km run")).toBe("12.3");
    expect(figure("kg lifted")).toBe(groupText(6420));
    // One of each: how the week split between them.
    expect(screen.getByRole("img", { name: "1 lift and 1 run" })).toBeVisible();
    // Newest first, and each opens its own post.
    expect(
      within(screen.getByRole("list", { name: "Sessions" }))
        .getAllByRole("link")
        .map((a) => a.getAttribute("href"))
    ).toEqual(["/activity/then-too", "/activity/then"]);
    expect(screen.getByRole("link", { name: /Push A/ })).toHaveTextContent(
      `${groupText(6420)} kg`
    );
    back();
    expect(figure("sessions")).toBe("0");
    expect(screen.getByText("No sessions shared this week")).toBeVisible();
    // Down to the first of the twelve, and no further.
    for (let i = 0; i < 9; i++) back();
    expect(screen.getByRole("button", { name: "Week before" })).toBeDisabled();
  });

  it("speaks the reader's units", () => {
    units.distance = "mi";
    units.lift = "lbs";
    draw({ posts: [run("r", at(0), 16093.44), lift("w", at(0), 1000)] });
    expect(figure("mi run")).toBe("10.0");
    expect(figure("lb lifted")).toBe(groupText(2205));
    units.distance = "km";
    units.lift = "kg";
  });

  it("names only the marks the weeks hold", () => {
    draw({ posts: [lift("w", at(0))] });
    expect(screen.getByText("Lift")).toBeVisible();
    expect(screen.queryByText("Run")).toBeNull();
  });

  it("holds a very busy week to seven rows until asked for the rest", () => {
    draw({
      posts: Array.from({ length: 11 }, (_, i) =>
        run(`r${i}`, at(1, i % 7) + i)
      ),
    });
    back();
    const rows = () =>
      within(screen.getByRole("list", { name: "Sessions" })).getAllByRole(
        "link"
      );
    expect(rows()).toHaveLength(7);
    fireEvent.click(screen.getByRole("button", { name: "Show all 11" }));
    expect(rows()).toHaveLength(11);
    expect(screen.queryByRole("button", { name: /Show all/ })).toBeNull();
  });

  it("says there is nothing yet, or nothing lately, with no grid", () => {
    const { unmount } = draw();
    expect(screen.getByText("Nothing yet.")).toBeVisible();
    expect(screen.queryByTestId("training-grid")).toBeNull();
    unmount();
    draw({ posts: [run("old", at(30))] });
    expect(screen.getByText("Nothing in the last 12 weeks.")).toBeVisible();
  });

  it("waits as the shape of what is coming, and says when it did not come", () => {
    const { unmount } = draw({ loading: true });
    expect(
      screen.getByRole("status", { name: "Loading shared training" })
    ).toBeInTheDocument();
    expect(screen.queryByText("Nothing yet.")).toBeNull();
    unmount();
    const onRetry = vi.fn();
    draw({ failed: true, onRetry });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn’t load these weeks."
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
