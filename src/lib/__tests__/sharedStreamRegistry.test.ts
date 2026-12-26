/**
 * A stream outlives the screen that opened it by a few minutes, so a tab
 * opened again is drawn as it was left (MO-1). What must hold: it closes in
 * the end, a reader who comes back keeps it, only so many wait at once, and
 * none is left open for an account that has gone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  STREAM_LINGER_MAX,
  STREAM_LINGER_MS,
  dropLingeringStreams,
  keepStream,
  lingerStream,
  resetSharedStreams,
} from "../sharedStreamRegistry";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  resetSharedStreams();
  vi.useRealTimers();
});

describe("a stream no screen is reading", () => {
  it("closes once its time is up, and not before", () => {
    const close = vi.fn();
    lingerStream({}, "ada", close);
    vi.advanceTimersByTime(STREAM_LINGER_MS - 1);
    expect(close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(close).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("stays when a reader comes back", () => {
    const stream = {};
    const close = vi.fn();
    lingerStream(stream, "ada", close);
    expect(keepStream(stream)).toBe(true);
    vi.advanceTimersByTime(STREAM_LINGER_MS * 2);
    expect(close).not.toHaveBeenCalled();
    // Nothing is waiting now, so there is nothing to keep.
    expect(keepStream(stream)).toBe(false);
  });

  it("gives up the longest-waiting one when too many wait", () => {
    const closes = Array.from({ length: STREAM_LINGER_MAX + 1 }, () => vi.fn());
    for (const close of closes) lingerStream({}, "ada", close);
    expect(closes[0]).toHaveBeenCalledExactlyOnceWith(true);
    for (const close of closes.slice(1)) expect(close).not.toHaveBeenCalled();
  });

  it("closes at once when the account changes, but only the other account's", () => {
    const [adas, bens] = [vi.fn(), vi.fn()];
    lingerStream({}, "ada", adas);
    lingerStream({}, "ben", bens);
    dropLingeringStreams("ben");
    expect(adas).toHaveBeenCalledExactlyOnceWith(true);
    expect(bens).not.toHaveBeenCalled();
    dropLingeringStreams(null);
    expect(bens).toHaveBeenCalledOnce();
  });
});
