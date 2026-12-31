import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Component, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* MapLibre 6 throws nothing when there is no WebGL2: it hands back a map
   with no painter, whose `remove` throws (createMap.ts). */
const h = vi.hoisted(() => ({
  fail: true,
  map: {
    painter: {} as object | undefined,
    on: vi.fn(),
    once: vi.fn(),
    off: vi.fn(),
    addControl: vi.fn(),
    remove: vi.fn(),
  },
}));
vi.mock("maplibre-gl", () => ({
  setWorkerUrl: vi.fn(),
  AttributionControl: class {},
  Map: vi.fn(function () {
    h.map.painter = h.fail ? undefined : {};
    return h.map;
  }),
}));
import RunMapLazy from "../RunMapLazy";

beforeEach(() => {
  h.fail = true;
  vi.clearAllMocks();
  h.map.remove.mockImplementation(() => {
    if (!h.map.painter) throw new TypeError("this.painter is undefined");
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("optional run map", () => {
  it("contains a map with no WebGL2 without unmounting run controls", async () => {
    const pause = vi.fn();
    render(
      <>
        <RunMapLazy points={[]} currentPoint={null} liveControls />
        <button onClick={pause}>Pause run</button>
      </>
    );
    expect(await screen.findByText("Map unavailable")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pause run" }));
    expect(pause).toHaveBeenCalledOnce();
    expect(
      screen.getByText(/depends on GPS permission and signal/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/still being recorded/)).not.toBeInTheDocument();
  });
  it("uses saved-run copy outside a live session", async () => {
    render(<RunMapLazy points={[]} currentPoint={null} height="h-44" />);
    expect(
      await screen.findByText("Your saved run details are still available.")
    ).toBeInTheDocument();
  });
  it("says what still works where the screen names it", async () => {
    render(
      <RunMapLazy points={[]} currentPoint={null} withoutMap="Runs still go." />
    );
    expect(await screen.findByText("Runs still go.")).toBeInTheDocument();
  });

  it("tells the live run, whose panel covers the words, once it asks", async () => {
    const tell = vi.fn();
    const map = (ask?: typeof tell) => (
      <RunMapLazy
        points={[]}
        currentPoint={null}
        liveControls
        onTilesUnavailable={ask}
      />
    );
    const view = render(map());
    await screen.findByText("Map unavailable");
    view.rerender(map(tell));
    view.rerender(map(tell));
    expect(tell).toHaveBeenCalledExactlyOnceWith(true);
  });

  /* Pressing Start closes the setup map. What a clean-up throws goes past
     the map's own boundary to the screen's, which took the recorder down
     (owner's phone, 30 December 2026). */
  class Screen extends Component<{ children: ReactNode }, { broke: boolean }> {
    state = { broke: false };
    static getDerivedStateFromError() {
      return { broke: true };
    }
    render() {
      return this.state.broke ? <p>Screen broke</p> : this.props.children;
    }
  }
  const setupThenRun = (running: boolean) => (
    <Screen>
      {running ? (
        <p>Recording</p>
      ) : (
        <RunMapLazy points={[]} currentPoint={null} />
      )}
    </Screen>
  );
  it("lets the run start when its map had no WebGL2", async () => {
    const view = render(setupThenRun(false));
    await screen.findByText("Map unavailable");
    view.rerender(setupThenRun(true));
    expect(screen.getByText("Recording")).toBeInTheDocument();
  });
  it("lets the run start when its map will not close", async () => {
    h.fail = false;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const view = render(setupThenRun(false));
    await vi.waitFor(() => expect(h.map.on).toHaveBeenCalled());
    h.map.remove.mockImplementation(() => {
      throw new TypeError("gone");
    });
    view.rerender(setupThenRun(true));
    expect(screen.getByText("Recording")).toBeInTheDocument();
  });

  it("still mounts and cleans up a supported map", async () => {
    h.fail = false;
    const view = render(<RunMapLazy points={[]} currentPoint={null} />);
    // Suspense resolves the module; the map subscribes to its load event.
    await vi.waitFor(() =>
      expect(h.map.on).toHaveBeenCalledWith("load", expect.any(Function))
    );
    expect(screen.queryByText("Map unavailable")).not.toBeInTheDocument();
    view.unmount();
    expect(h.map.remove).toHaveBeenCalledOnce();
  });
});
