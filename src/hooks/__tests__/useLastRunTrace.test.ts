import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useLastRunTrace } from "@/hooks/useLastRunTrace";

const h = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("@/lib/savedRuns", () => ({ readRecentRunTraces: h.read }));

const trace = (timestamp: number, count = 3) =>
  Array.from({ length: count }, (_, i) => ({
    lat: 51.5 + i / 1000,
    lon: -0.1,
    timestamp: timestamp + i,
  }));

beforeEach(() => {
  h.read.mockReset();
});
afterEach(cleanup);

it("is the newest run that kept a trace, wherever the read put it", async () => {
  h.read.mockResolvedValue({
    runs: [
      { points: trace(900, 1) },
      { points: trace(100) },
      // Saved on this phone and not yet synced: laid on last.
      { points: trace(500) },
    ],
    known: true,
  });
  const { result } = renderHook(() => useLastRunTrace("u1", true));
  await waitFor(() => expect(result.current).not.toBeNull());
  expect(result.current![0].timestamp).toBe(500);
});

it("reads nothing until it is wanted, and once", async () => {
  h.read.mockResolvedValue({ runs: [{ points: trace(1) }], known: true });
  const { result, rerender } = renderHook(
    ({ wanted }) => useLastRunTrace("u1", wanted),
    { initialProps: { wanted: false } }
  );
  expect(h.read).not.toHaveBeenCalled();
  rerender({ wanted: true });
  await waitFor(() => expect(result.current).not.toBeNull());
  rerender({ wanted: false });
  rerender({ wanted: true });
  expect(h.read).toHaveBeenCalledTimes(1);
});

it("never hands one account another's run", async () => {
  h.read.mockResolvedValue({ runs: [{ points: trace(1) }], known: true });
  const { result, rerender } = renderHook(
    ({ uid }) => useLastRunTrace(uid, true),
    { initialProps: { uid: "u1" } }
  );
  await waitFor(() => expect(result.current).not.toBeNull());
  h.read.mockReturnValue(new Promise(() => {}));
  rerender({ uid: "u2" });
  expect(result.current).toBeNull();
});
