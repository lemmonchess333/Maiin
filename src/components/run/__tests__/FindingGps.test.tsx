import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { AnimatePresence } from "framer-motion";
import type { ComponentProps } from "react";
import FindingGps from "../FindingGps";
import { restoreRealTimers } from "@/test/fakeTimers";
import { groupText } from "@/test/localeGrouping";

type Props = ComponentProps<typeof FindingGps>;
const spies = {
  onStartNow: vi.fn(),
  onTreadmill: vi.fn(),
  onNoGps: vi.fn(),
  onOpenSettings: vi.fn(),
  onCancel: vi.fn(),
  onCoverChange: vi.fn(),
};
const props = (over: Partial<Props> = {}): Props => ({
  accuracy: 45,
  quality: "weak",
  located: true,
  seconds: 0,
  denied: false,
  failed: false,
  native: true,
  ...spies,
  ...over,
});
const row = (name: RegExp) => screen.queryByRole("button", { name });
const startNow = () => screen.getByRole("button", { name: "Start now" });

beforeEach(() => Object.values(spies).forEach((spy) => spy.mockClear()));
afterEach(async () => {
  await restoreRealTimers();
  cleanup();
});

describe("FindingGps", () => {
  it("waits by itself first: what happens next, a quiet Start now, and the treadmill", () => {
    render(<FindingGps {...props()} />);
    expect(screen.getByRole("status")).toHaveTextContent("Finding GPS");
    expect(
      screen.getByText("Your run starts by itself when GPS finds you.")
    ).toBeVisible();
    expect(screen.getByText("±45 m")).toBeInTheDocument();
    expect(screen.getByText("Weak GPS signal")).toBeInTheDocument();
    expect(startNow().className).not.toContain("bg-running-fill");
    expect(row(/^On a treadmill/)).toBeVisible();
    expect(row(/^Track without GPS/)).toBeNull();
    fireEvent.click(startNow());
    expect(spies.onStartNow).toHaveBeenCalledTimes(1);
  });

  it("takes no tap as it comes up under the one that skipped the countdown", () => {
    vi.useFakeTimers();
    const { container } = render(<FindingGps {...props()} />);
    const sheet = container.firstElementChild!.lastElementChild!;
    expect(sheet).not.toHaveClass("pointer-events-auto");
    act(() => vi.advanceTimersByTime(500));
    expect(sheet).toHaveClass("pointer-events-auto");
  });

  it("after 15 seconds Start now is the coral button and Track without GPS opens, taking no tap for half a second", () => {
    vi.useFakeTimers();
    const { rerender } = render(<FindingGps {...props({ seconds: 14 })} />);
    expect(row(/^Track without GPS/)).toBeNull();
    rerender(<FindingGps {...props({ seconds: 15 })} />);
    expect(screen.getByRole("status")).toHaveTextContent("Still looking");
    expect(startNow().className).toContain("bg-running-fill");
    const group = row(/^Track without GPS/)!.closest("section")!;
    expect(group).toHaveClass("pointer-events-none");
    act(() => vi.advanceTimersByTime(500));
    expect(group).not.toHaveClass("pointer-events-none");
    fireEvent.click(row(/^Track without GPS/)!);
    expect(spies.onNoGps).toHaveBeenCalledTimes(1);
  });

  it("offers Track without GPS at once when the phone says it cannot get a signal", () => {
    render(<FindingGps {...props({ failed: true, accuracy: null })} />);
    expect(
      screen.getByText(/^Can’t get a GPS signal right now\./)
    ).toBeInTheDocument();
    expect(row(/^Track without GPS/)).toBeVisible();
  });

  it("with location off, Settings comes first and there is nothing to start", () => {
    render(<FindingGps {...props({ denied: true, located: false })} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Location is off for Tropos"
    );
    expect(screen.queryByRole("button", { name: "Start now" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open Settings" }));
    expect(spies.onOpenSettings).toHaveBeenCalledTimes(1);
    const rows = screen
      .getAllByRole("button")
      .map((button) => button.textContent ?? "");
    expect(
      rows.findIndex((t) => t.startsWith("Track without GPS"))
    ).toBeLessThan(rows.findIndex((t) => t.startsWith("On a treadmill")));
  });

  it("says Precise Location looks off when the fix is still kilometres wide, and opens Settings", () => {
    const { rerender } = render(
      <FindingGps {...props({ accuracy: 5000, seconds: 14 })} />
    );
    // A first fix is often rough: it is given its time first.
    expect(screen.getByRole("status")).toHaveTextContent("Finding GPS");
    expect(screen.queryByRole("button", { name: "Open Settings" })).toBeNull();

    rerender(<FindingGps {...props({ accuracy: 5000, seconds: 15 })} />);
    expect(screen.getByText(`±${groupText(5000)} m`)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Precise Location looks off"
    );
    expect(
      screen.getByText(
        "Turn it on for Tropos in Settings to record your route and distance."
      )
    ).toBeVisible();
    // Standing in the open does not help this.
    expect(screen.queryByText(/Stand in the open/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open Settings" }));
    expect(spies.onOpenSettings).toHaveBeenCalledTimes(1);
    // Above Start now, so nothing below it moves; and one filled button.
    const names = screen
      .getAllByRole("button")
      .map((button) => button.textContent ?? "");
    expect(names.indexOf("Open Settings")).toBe(names.indexOf("Start now") - 1);
    expect(startNow().className).not.toContain("bg-running-fill");
  });

  it("keeps the usual words for a poor signal", () => {
    render(<FindingGps {...props({ accuracy: 900, seconds: 30 })} />);
    expect(screen.getByRole("status")).toHaveTextContent("Still looking");
    expect(screen.queryByRole("button", { name: "Open Settings" })).toBeNull();
  });

  it("on the web, says a rough location is the browser’s setting", () => {
    render(
      <FindingGps {...props({ accuracy: 5000, seconds: 15, native: false })} />
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Only a rough location"
    );
    expect(screen.getByText(/in your browser’s settings/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Open Settings" })).toBeNull();
    expect(startNow().className).toContain("bg-running-fill");
  });

  it("on the web, says where location is allowed and offers no button it cannot keep", () => {
    render(
      <FindingGps {...props({ denied: true, located: false, native: false })} />
    );
    expect(screen.getByText(/in your browser’s settings/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Settings" })).toBeNull();
  });

  it("draws the search only while there is no place, never over the real circle", () => {
    const { container, rerender } = render(
      <FindingGps {...props({ located: false, accuracy: null })} />
    );
    expect(container.querySelector(".gps-search")).not.toBeNull();
    expect(screen.queryByText(/^±/)).toBeNull();
    rerender(<FindingGps {...props()} />);
    expect(container.querySelector(".gps-search")).toBeNull();
  });

  it("the X cancels, and nothing on the sheet can be tapped as it leaves", () => {
    const { container, rerender } = render(
      <AnimatePresence>
        <FindingGps key="gps" {...props()} />
      </AnimatePresence>
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(spies.onCancel).toHaveBeenCalledTimes(1);
    rerender(<AnimatePresence>{null}</AnimatePresence>);
    expect(container.firstElementChild).toHaveAttribute("inert");
    expect(screen.queryByText("Start now")).toBeNull();
  });
});
