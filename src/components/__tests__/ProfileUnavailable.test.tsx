// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  waitFor,
  act,
  fireEvent,
} from "@testing-library/react";
import ProfileUnavailable from "../ProfileUnavailable";
import { restoreRealTimers } from "@/test/fakeTimers";

const connection = (online: boolean) =>
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
// Without a connection the message shows at once, with nothing read yet.
beforeEach(() => void connection(false));
afterEach(async () => {
  await restoreRealTimers();
  cleanup();
  vi.restoreAllMocks();
});

describe("ProfileUnavailable", () => {
  it("says the account could not be loaded, and that it has not changed", () => {
    render(<ProfileUnavailable onRetry={vi.fn()} onSignOut={vi.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn’t load your account"
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Your account hasn’t changed."
    );
  });

  it("reads the profile again on Try again", async () => {
    const onRetry = vi.fn().mockResolvedValue(undefined);
    render(<ProfileUnavailable onRetry={onRetry} onSignOut={vi.fn()} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("says it tried when the read fails again", async () => {
    const onRetry = vi.fn().mockRejectedValue(new Error("unavailable"));
    render(<ProfileUnavailable onRetry={onRetry} onSignOut={vi.fn()} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Still no answer.")
    );
    // And it can be tried a third time.
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  });

  it("tries by itself when the connection comes back", async () => {
    const onRetry = vi.fn().mockResolvedValue(undefined);
    render(<ProfileUnavailable onRetry={onRetry} onSignOut={vi.fn()} />);
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("does not start a second read while one is out", async () => {
    let finish!: () => void;
    const onRetry = vi.fn(
      () => new Promise<void>((resolve) => (finish = resolve))
    );
    render(<ProfileUnavailable onRetry={onRetry} onSignOut={vi.fn()} />);
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      window.dispatchEvent(new Event("online"));
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
    await act(async () => finish());
  });

  it("offers a way out to another account", async () => {
    const onSignOut = vi.fn().mockResolvedValue(undefined);
    render(<ProfileUnavailable onRetry={vi.fn()} onSignOut={onSignOut} />);
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  /* The owner's phone, 30 December 2026: the first read after signing in
     failed, a later one worked, and the message stood in between. */
  describe("with a connection", () => {
    const pass = (ms: number) =>
      act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    beforeEach(() => {
      vi.useFakeTimers();
      connection(true);
    });

    it("reads again as if still loading before it says anything", async () => {
      const onRetry = vi.fn().mockRejectedValue(new Error("unavailable"));
      render(<ProfileUnavailable onRetry={onRetry} onSignOut={vi.fn()} />);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByRole("status")).toBeInTheDocument();
      await pass(500);
      await pass(1500);
      expect(onRetry).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("alert")).toBeNull();
      await pass(3000);
      expect(onRetry).toHaveBeenCalledTimes(3);
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Couldn’t load your account"
      );
      // Nobody pressed anything, so it does not say "Still no answer".
      expect(screen.getByRole("alert")).not.toHaveTextContent("Still");
    });

    it("gives the way out even when the read never answers", async () => {
      const onRetry = vi.fn(() => new Promise<void>(() => {}));
      render(<ProfileUnavailable onRetry={onRetry} onSignOut={vi.fn()} />);
      await pass(500);
      expect(screen.queryByRole("alert")).toBeNull();
      await pass(8500);
      expect(
        screen.getByRole("button", { name: "Sign out" })
      ).toBeInTheDocument();
    });

    it("goes on trying under the message, and when the app is opened again", async () => {
      const onRetry = vi.fn().mockRejectedValue(new Error("unavailable"));
      render(<ProfileUnavailable onRetry={onRetry} onSignOut={vi.fn()} />);
      await pass(500);
      await pass(1500);
      await pass(3000);
      expect(screen.getByRole("alert")).toBeInTheDocument();
      onRetry.mockClear();
      await pass(10_000);
      expect(onRetry).toHaveBeenCalledTimes(1);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(onRetry).toHaveBeenCalledTimes(2);
    });
  });
});
