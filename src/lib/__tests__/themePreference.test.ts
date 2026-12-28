// @vitest-environment jsdom
/**
 * Which theme the app opens in, asked of the two places that answer: the
 * script that paints the first frame (public/init.js, run here as it ships)
 * and the module that takes over once React is up. A new account follows
 * the phone; a picked theme is kept; and the two agree, or a cold start
 * flashes the other one.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyTheme,
  followPhoneTheme,
  forgetTheme,
  themeOf,
} from "../themePreference";

const KEY = "tropos-dark-mode";
const INIT = readFileSync(resolve(process.cwd(), "public/init.js"), "utf8");
const root = document.documentElement;
const dark = () => root.classList.contains("dark");

const phone = { dark: false, listeners: new Set<() => void>() };
const setPhone = (next: boolean) => {
  phone.dark = next;
  for (const l of phone.listeners) l();
};

/** A cold start: a bare document, then the script. */
function coldStart(automated = false) {
  root.className = "";
  delete root.dataset.launch;
  document.head.innerHTML = '<meta name="theme-color" content="#0e0e11" />';
  Object.defineProperty(navigator, "webdriver", {
    configurable: true,
    get: () => automated,
  });
  new Function(INIT)();
}

const bar = () =>
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content;

beforeEach(() => {
  vi.useFakeTimers();
  phone.dark = false;
  phone.listeners.clear();
  localStorage.clear();
  root.className = "";
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query === "(prefers-color-scheme: dark)" && phone.dark;
    },
    addEventListener: (_: string, l: () => void) => phone.listeners.add(l),
    removeEventListener: (_: string, l: () => void) =>
      phone.listeners.delete(l),
  })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  delete root.dataset.launch;
  root.className = "";
});

describe("the first frame", () => {
  it.each([
    [true, true],
    [false, false],
  ])("nothing picked, phone dark %s: opens dark %s", (phoneDark, expected) => {
    phone.dark = phoneDark;
    coldStart();
    expect(dark()).toBe(expected);
    expect(root.dataset.launch).toBe(expected ? "dark" : "light");
    expect(bar()).toBe(expected ? "#0e0e11" : "#f2f2f5");
  });

  it("a picked theme is kept, whatever the phone is set to", () => {
    applyTheme("dark");
    coldStart();
    expect(dark()).toBe(true);

    applyTheme("light");
    phone.dark = true;
    coldStart();
    expect(dark()).toBe(false);
  });

  it("agrees with what the app last drew, for every choice and phone", () => {
    for (const choice of ["dark", "light", "system"] as const)
      for (const phoneDark of [true, false]) {
        phone.dark = phoneDark;
        applyTheme(choice);
        const drawn = dark();
        coldStart();
        expect(dark(), `${choice}, phone dark ${phoneDark}`).toBe(drawn);
      }
  });

  it("gives up the launch frame when the app never mounts, and only then", () => {
    coldStart();
    root.classList.remove("booting"); // LaunchSplash has taken over
    vi.advanceTimersByTime(12_000);
    expect(root.dataset.launch).toBe("light");

    coldStart();
    vi.advanceTimersByTime(12_000);
    expect(root.dataset.launch).toBeUndefined();
    expect(root.classList.contains("booting")).toBe(false);
  });

  it("shows no launch frame under automation", () => {
    coldStart(true);
    expect(root.dataset.launch).toBeUndefined();
  });
});

describe("an account's choice", () => {
  it("no `darkMode` is following the phone", () => {
    expect(themeOf(undefined)).toBe("system");
    expect(themeOf(true)).toBe("dark");
    expect(themeOf(false)).toBe("light");
  });

  it("turns with the phone only while nothing is picked", () => {
    const stop = followPhoneTheme();
    applyTheme("system");
    setPhone(true);
    expect(dark()).toBe(true);
    setPhone(false);
    expect(dark()).toBe(false);

    applyTheme("light");
    setPhone(true);
    expect(dark()).toBe(false);

    stop();
    applyTheme("system");
    setPhone(false);
    expect(dark()).toBe(true);
  });

  it("signing out leaves the next person the phone's own theme", () => {
    applyTheme("dark");
    forgetTheme();
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(dark()).toBe(false);
  });
});
