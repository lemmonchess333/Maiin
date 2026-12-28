/**
 * Adding a private zone (Location privacy, DESIGN_DECISIONS §14bc): it is
 * placed on a map and seen before it is saved, and nothing is written until
 * Save. The map itself needs WebGL, so a stand-in takes its props here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useEffect, type ComponentProps } from "react";
import type ZoneMapType from "../ZoneMap";
import type { PrivacyZone } from "@/lib/privacyZones";

type MapProps = ComponentProps<typeof ZoneMapType>;
const map = vi.hoisted(() => ({
  props: null as unknown,
  slow: false,
  broken: false,
}));
vi.mock("../ZoneMap", () => ({
  default: function MapStandIn(props: MapProps) {
    if (map.broken) throw new Error("the map did not download");
    map.props = props;
    const { at, onMove } = props;
    // It answers where its middle is once drawn, and as it moves.
    useEffect(() => {
      if (!map.slow) onMove(at);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- on a new place only, as the map does
    }, [at]);
    return <div data-testid="map" />;
  },
}));
const onMap = () => map.props as MapProps;

const world = vi.hoisted(() => ({
  isOnline: true,
  trace: null as { lat: number; lon: number }[] | null,
}));
vi.mock("@/hooks/useOnlineStatus", () => ({
  useOnlineStatus: () => ({ isOnline: world.isOnline }),
}));
vi.mock("@/hooks/useLastRunTrace", () => ({
  useLastRunTrace: () => world.trace,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toast }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import ZoneEditor from "../ZoneEditor";

const HERE = { lat: 51.5, lon: -0.1 };
const locate = vi.fn();
const found = () =>
  locate.mockImplementation((ok: PositionCallback) =>
    ok({
      coords: { latitude: HERE.lat, longitude: HERE.lon },
    } as GeolocationPosition)
  );
const refused = () =>
  locate.mockImplementation((_: unknown, no: PositionErrorCallback) =>
    no({ code: 1 } as GeolocationPositionError)
  );

function open(zones: Pick<PrivacyZone, "name">[] = []) {
  const addZone = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  render(
    <ZoneEditor
      uid="u1"
      zones={zones as PrivacyZone[]}
      addZone={addZone}
      onClose={onClose}
    />
  );
  return { addZone, onClose };
}
const saveButton = () => screen.getByRole("button", { name: /^Save / });

beforeEach(() => {
  world.isOnline = true;
  world.trace = null;
  map.props = null;
  map.slow = false;
  map.broken = false;
  toast.success.mockReset();
  toast.error.mockReset();
  locate.mockReset();
  found();
  vi.stubGlobal("navigator", {
    ...navigator,
    geolocation: { getCurrentPosition: locate },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ZoneEditor", () => {
  it("opens where the phone is, and saves nothing by itself", async () => {
    const { addZone, onClose } = open();
    await screen.findByTestId("map");
    expect(onMap().at).toEqual(HERE);
    expect(onMap().radiusM).toBe(500);
    expect(
      await screen.findByText("Drag the map to move it")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
    expect(addZone).not.toHaveBeenCalled();
  });

  it("saves the size picked, where the map was dragged to", async () => {
    const { addZone, onClose } = open();
    await screen.findByTestId("map");
    fireEvent.click(screen.getByRole("radio", { name: "1 km" }));
    expect(onMap().radiusM).toBe(1000);
    act(() => {
      onMap().onDrag();
      onMap().onMove({ lat: 51.6, lon: -0.2 });
    });
    expect(screen.queryByText("Drag the map to move it")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save 1 km zone" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(addZone).toHaveBeenCalledExactlyOnceWith({
      name: "Home",
      lat: 51.6,
      lon: -0.2,
      radiusMeters: 1000,
    });
    expect(toast.success).toHaveBeenCalled();
  });

  it("cannot be saved before the map is there to show it", async () => {
    map.slow = true;
    open();
    await screen.findByTestId("map");
    expect(saveButton()).toBeDisabled();
    act(() => onMap().onMove(HERE));
    expect(saveButton()).toBeEnabled();
  });

  it("does not pull the map from under a hand when the place comes late", async () => {
    world.trace = [
      { lat: 52, lon: -1 },
      { lat: 52.01, lon: -1 },
    ];
    let answer: PositionCallback = () => {};
    locate.mockImplementation((ok: PositionCallback) => {
      answer = ok;
    });
    open();
    await screen.findByTestId("map");
    expect(onMap().at).toEqual({ lat: 52, lon: -1 });
    // The map mounts before its first position reaches the editor.
    expect(
      await screen.findByText("Finding where you are…")
    ).toBeInTheDocument();
    act(() => onMap().onDrag());
    await act(async () =>
      answer({
        coords: { latitude: HERE.lat, longitude: HERE.lon },
      } as GeolocationPosition)
    );
    expect(onMap().at).toEqual({ lat: 52, lon: -1 });
  });

  it("asks for a name before it saves", async () => {
    const { addZone } = open([
      { name: "Home" },
      { name: "Work" },
      { name: "Gym" },
    ]);
    await screen.findByTestId("map");
    fireEvent.click(saveButton());
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a zone name");
    expect(addZone).not.toHaveBeenCalled();
    const field = screen.getByRole("textbox", { name: "Privacy zone name" });
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(field, { target: { value: " Nan’s " } });
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(addZone).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Nan’s" })
      )
    );
  });

  it("stays open with what was set when the save fails", async () => {
    const { addZone, onClose } = open();
    addZone.mockRejectedValue(new Error("network"));
    await screen.findByTestId("map");
    fireEvent.click(screen.getByRole("radio", { name: "750 m" }));
    fireEvent.click(saveButton());
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.success).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(saveButton()).toHaveTextContent("Save 750 m zone");
    expect(saveButton()).toBeEnabled();
  });

  it("says when the phone cannot be placed, and tries again", async () => {
    refused();
    open();
    expect(
      await screen.findByText("Couldn’t get your location")
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
    found();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByTestId("map");
    expect(screen.queryByText("Couldn’t get your location")).toBeNull();
    await waitFor(() => expect(saveButton()).toBeEnabled());
  });

  it("places it on the last run when the phone cannot be placed", async () => {
    refused();
    world.trace = [
      { lat: 52, lon: -1 },
      { lat: 52.01, lon: -1 },
    ];
    open();
    await screen.findByTestId("map");
    expect(
      await screen.findByText("No location. Drag the map to place it")
    ).toBeInTheDocument();
    await waitFor(() => expect(saveButton()).toBeEnabled());
  });

  it("says why it cannot be saved offline", async () => {
    world.isOnline = false;
    open();
    await screen.findByTestId("map");
    expect(saveButton()).toBeDisabled();
    expect(
      screen.getByText("You’re offline. Connect to save a zone.")
    ).toBeInTheDocument();
  });

  it("saves round where the phone is when the map cannot be drawn", async () => {
    const { addZone } = open();
    await screen.findByTestId("map");
    act(() => onMap().onFail());
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The map couldn’t loadYou can still save a zone around where you are now."
    );
    expect(screen.queryByTestId("map")).toBeNull();
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(addZone).toHaveBeenCalledWith(expect.objectContaining(HERE))
    );
  });

  it("says the same when the map does not download", async () => {
    map.broken = true;
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The map couldn’t load"
    );
    expect(saveButton()).toBeEnabled();
    quiet.mockRestore();
  });

  it("saves nothing with neither the map nor the phone's place", async () => {
    refused();
    world.trace = [
      { lat: 52, lon: -1 },
      { lat: 52.01, lon: -1 },
    ];
    open();
    await screen.findByTestId("map");
    act(() => onMap().onFail());
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Check your connection, then open this again."
    );
    expect(saveButton()).toBeDisabled();
  });
});
