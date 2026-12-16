import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BackDismissContext, type BackDismissApi } from "@/lib/backDismiss";
import { useEdgeSwipeBack } from "../useEdgeSwipeBack";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/platform", () => ({ isNativePlatform: () => true }));

const ROOTS = ["/", "/program", "/food", "/social", "/history"];

function Shell({ label, path }: { label: string; path: string }) {
  const handlers = useEdgeSwipeBack({
    pathname: path,
    rootRoutes: ROOTS,
  });
  return (
    <main data-testid="swipe-host" {...handlers}>
      <p>{label}</p>
    </main>
  );
}

function Harness({
  initialEntries,
  backApi = null,
}: {
  initialEntries: string[];
  backApi?: BackDismissApi | null;
}) {
  const tree = (
    <MemoryRouter initialEntries={initialEntries}>
      <Routes>
        <Route path="/" element={<Shell label="Home" path="/" />} />
        <Route
          path="/settings/profile"
          element={<Shell label="Profile settings" path="/settings/profile" />}
        />
        <Route path="/run" element={<Shell label="Live run" path="/run" />} />
      </Routes>
    </MemoryRouter>
  );
  return backApi ? (
    <BackDismissContext.Provider value={backApi}>
      {tree}
    </BackDismissContext.Provider>
  ) : (
    tree
  );
}

function swipe(
  el: Element,
  startX: number,
  endX: number,
  startY = 200,
  endY = 204
) {
  fireEvent.touchStart(el, {
    touches: [{ clientX: startX, clientY: startY }],
  });
  fireEvent.touchEnd(el, {
    changedTouches: [{ clientX: endX, clientY: endY }],
  });
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("useEdgeSwipeBack", () => {
  it("navigates back on a deliberate left-edge right-swipe from a pushed route", () => {
    render(<Harness initialEntries={["/", "/settings/profile"]} />);
    expect(screen.getByText("Profile settings")).toBeInTheDocument();

    swipe(screen.getByTestId("swipe-host"), 12, 110);
    expect(screen.getByText("Home")).toBeInTheDocument();
  });

  it("ignores gestures that start away from the left edge", () => {
    render(<Harness initialEntries={["/", "/settings/profile"]} />);
    swipe(screen.getByTestId("swipe-host"), 60, 180);
    expect(screen.getByText("Profile settings")).toBeInTheDocument();
  });

  it("does not fire on blocked live-session routes like /run", () => {
    render(<Harness initialEntries={["/", "/run"]} />);
    swipe(screen.getByTestId("swipe-host"), 10, 140);
    expect(screen.getByText("Live run")).toBeInTheDocument();
  });

  it("hands off to BackDismissContext before navigating when an overlay is open", () => {
    const dispatchBack = vi.fn(() => true);
    render(
      <Harness
        initialEntries={["/", "/settings/profile"]}
        backApi={{ register: () => () => {}, dispatchBack }}
      />
    );
    swipe(screen.getByTestId("swipe-host"), 10, 130);
    expect(dispatchBack).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Profile settings")).toBeInTheDocument();
  });
});
