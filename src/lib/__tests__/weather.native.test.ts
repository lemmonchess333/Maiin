/**
 * getCurrentWeather in the iPhone app. WKWebView's
 * navigator.permissions.query reads "prompt" for location whatever the
 * person chose (and before iOS 16 there is no navigator.permissions), so
 * the web path's permission check gave no weather on any iPhone run. In
 * the app the position comes from the native location source instead,
 * which never asks for permission: a fix no older than five minutes
 * (the web path's maximumAge) is used, an older one waits for a fresh
 * one, and a refusal or no fix in time gives no weather, quietly.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const call = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("firebase/functions", () => ({
  getFunctions: () => ({}),
  httpsCallable: () => call.fn,
}));

vi.mock("../platform", () => ({ isNativePlatform: () => true }));

const native = vi.hoisted(() => ({
  getCurrent: vi.fn(),
  watch: vi.fn(),
  clear: vi.fn(),
}));
vi.mock("../nativeLocationSource", () => ({
  nativeLocationSource: {
    getCurrent: native.getCurrent,
    watch: native.watch,
  },
}));

const READING = {
  temperature: 31,
  feelsLike: 34,
  humidity: 70,
  windSpeed: 6,
  weatherCode: 1,
  description: "Fair",
};

const NOW = new Date("2026-07-15T08:00:00Z").getTime();
const MINUTE = 60 * 1000;

function fix(ageMs: number, latitude = 51.507351, longitude = -0.127758) {
  return {
    coords: { latitude, longitude },
    timestamp: NOW - ageMs,
  } as GeolocationPosition;
}

function refused() {
  return { code: 1, message: "Permission denied." } as GeolocationPositionError;
}

function timedOut() {
  return { code: 3, message: "Timeout expired" } as GeolocationPositionError;
}

const query = vi.fn();
const getCurrentPosition = vi.fn();

async function load() {
  vi.resetModules();
  return import("../weather");
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(NOW);
  call.fn.mockReset();
  call.fn.mockResolvedValue({ data: READING });
  native.getCurrent.mockReset();
  native.watch.mockReset();
  native.clear.mockReset();
  native.watch.mockImplementation(() => ({ clear: native.clear }));
  // WKWebView: the query reads "prompt" for good.
  query.mockReset();
  query.mockResolvedValue({ state: "prompt" });
  getCurrentPosition.mockReset();
  vi.stubGlobal("navigator", {
    permissions: { query },
    geolocation: { getCurrentPosition },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("getCurrentWeather in the app", () => {
  it("reads a fresh native fix, though WKWebView's permission query says prompt", async () => {
    native.getCurrent.mockImplementation(
      (_o: PositionOptions, ok: PositionCallback) => ok(fix(30 * 1000))
    );
    const { getCurrentWeather } = await load();
    expect(await getCurrentWeather()).toEqual(READING);
    expect(call.fn).toHaveBeenCalledWith({ lat: 51.51, lon: -0.13 });
    // The web's permission query and geolocation are never the source here.
    expect(query).not.toHaveBeenCalled();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(native.getCurrent).toHaveBeenCalledWith(
      { timeout: 5000 },
      expect.any(Function),
      expect.any(Function)
    );
    expect(native.watch).not.toHaveBeenCalled();
  });

  it("uses a fix five minutes old, as the web's maximumAge does", async () => {
    native.getCurrent.mockImplementation(
      (_o: PositionOptions, ok: PositionCallback) => ok(fix(5 * MINUTE))
    );
    const { getCurrentWeather } = await load();
    expect(await getCurrentWeather()).toEqual(READING);
    expect(native.watch).not.toHaveBeenCalled();
  });

  it("never sends a stale cached fix: it waits for a fresh one, from a watch that never asks", async () => {
    // CoreLocation's last-known fix, from another city hours ago.
    native.getCurrent.mockImplementation(
      (_o: PositionOptions, ok: PositionCallback) =>
        ok(fix(3 * 60 * MINUTE, 55.953251, -3.188267))
    );
    let onFix: PositionCallback = () => {};
    native.watch.mockImplementation(
      (_o: PositionOptions, ok: PositionCallback) => {
        onFix = ok;
        return { clear: native.clear };
      }
    );
    const { getCurrentWeather } = await load();
    const pending = getCurrentWeather();
    await vi.advanceTimersByTimeAsync(1000);
    expect(native.watch).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(Function),
      expect.any(Function),
      "warm"
    );
    expect(call.fn).not.toHaveBeenCalled();
    onFix(fix(0));
    expect(await pending).toEqual(READING);
    expect(call.fn).toHaveBeenCalledOnce();
    expect(call.fn).toHaveBeenCalledWith({ lat: 51.51, lon: -0.13 });
    expect(native.clear).toHaveBeenCalled();
  });

  it("gives no weather when only a stale fix comes in time", async () => {
    native.getCurrent.mockImplementation(
      (_o: PositionOptions, ok: PositionCallback) => ok(fix(6 * MINUTE))
    );
    const { getCurrentWeather } = await load();
    const pending = getCurrentWeather();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toBeNull();
    expect(call.fn).not.toHaveBeenCalled();
    // The fresh-fix watch is stopped, so location isn't left on.
    expect(native.clear).toHaveBeenCalled();
  });

  it("gives no weather, quietly, once location is refused", async () => {
    native.getCurrent.mockImplementation(
      (
        _o: PositionOptions,
        _ok: PositionCallback,
        fail: PositionErrorCallback
      ) => fail(refused())
    );
    const { getCurrentWeather } = await load();
    expect(await getCurrentWeather()).toBeNull();
    expect(call.fn).not.toHaveBeenCalled();
    expect(native.watch).not.toHaveBeenCalled();
  });

  it("gives no weather while location is undecided: the fix times out", async () => {
    native.getCurrent.mockImplementation(
      (
        _o: PositionOptions,
        _ok: PositionCallback,
        fail: PositionErrorCallback
      ) => setTimeout(() => fail(timedOut()), 5000)
    );
    const { getCurrentWeather } = await load();
    const pending = getCurrentWeather();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toBeNull();
    expect(call.fn).not.toHaveBeenCalled();
    expect(native.watch).not.toHaveBeenCalled();
  });

  it("asks again on the next read after one gave no weather", async () => {
    native.getCurrent.mockImplementationOnce(
      (
        _o: PositionOptions,
        _ok: PositionCallback,
        fail: PositionErrorCallback
      ) => fail(timedOut())
    );
    native.getCurrent.mockImplementation(
      (_o: PositionOptions, ok: PositionCallback) => ok(fix(0))
    );
    const { getCurrentWeather } = await load();
    expect(await getCurrentWeather()).toBeNull();
    expect(await getCurrentWeather()).toEqual(READING);
    expect(native.getCurrent).toHaveBeenCalledTimes(2);
  });
});
