import { beforeEach, describe, expect, it, vi } from "vitest";
import { Activity } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  EducationLaneProvider,
  useEducationCard,
} from "@/components/EducationLaneProvider";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/auth", () => ({ useUidForStorageKey: () => "u1" }));

import WidgetsRow from "../WidgetsRow";

/** A card that comes before the widgets in the lane. */
function FirstWeek() {
  useEducationCard({ id: "welcome-coachmark", priority: 30, eligible: true });
  return null;
}

function show(sessions: number) {
  return render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<WidgetsRow sessions={sessions} />} />
        <Route path="/settings/widgets" element={<p>Widgets page</p>} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => localStorage.clear());

describe("WidgetsRow", () => {
  it("waits for the third session", () => {
    const { container } = show(2);
    expect(container).toBeEmptyDOMElement();
  });

  it("never arrives above what Home already shows: it waits for the next visit", async () => {
    const home = (sessions: number, mode: "visible" | "hidden") => (
      <MemoryRouter>
        <EducationLaneProvider>
          <Activity mode={mode}>
            <WidgetsRow sessions={sessions} />
          </Activity>
        </EducationLaneProvider>
      </MemoryRouter>
    );
    const row = () => screen.queryByRole("link", { name: /^Widgets/ });
    const tick = () => act(() => new Promise((r) => setTimeout(r, 5)));
    // Home is drawn before the sessions are counted.
    const view = render(home(0, "visible"));
    view.rerender(home(5, "visible"));
    await tick();
    expect(row()).toBeNull();

    view.rerender(home(5, "hidden"));
    await tick();
    view.rerender(home(5, "visible"));
    // There as the page is, not a tick later.
    expect(row()).toBeVisible();
    await tick();
    expect(row()).toBeVisible();
  });

  it("opens with Home on the next launch, before the sessions are counted", () => {
    const home = (sessions: number, first = false) => (
      <MemoryRouter>
        <EducationLaneProvider>
          {first && <FirstWeek />}
          <WidgetsRow sessions={sessions} />
        </EducationLaneProvider>
      </MemoryRouter>
    );
    const row = () => screen.queryByRole("link", { name: /^Widgets/ });
    render(home(5)).unmount();

    // A launch: nothing is counted yet, and the row is in the first draw.
    const launch = render(home(0));
    expect(row()).toBeVisible();
    launch.rerender(home(5));
    expect(row()).toBeVisible();
    launch.unmount();

    // A card that comes before it takes the turn, and is remembered too.
    const taken = render(home(0, true));
    expect(row()).toBeNull();
    taken.unmount();
    render(home(0));
    expect(row()).toBeNull();
  });

  it("opens the Widgets page, and is not offered again", () => {
    const first = show(3);
    fireEvent.click(screen.getByRole("link", { name: /^Widgets/ }));
    expect(screen.getByText("Widgets page")).toBeInTheDocument();
    first.unmount();
    expect(show(9).container).toBeEmptyDOMElement();
  });

  it("goes for good on its cross", () => {
    localStorage.setItem("tropos-widgets-waiting:u1", "1");
    const first = show(3);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss widgets" }));
    expect(first.container).toBeEmptyDOMElement();
    first.unmount();
    expect(show(3).container).toBeEmptyDOMElement();
  });
});
