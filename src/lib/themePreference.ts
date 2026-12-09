import { readString } from "@/lib/localStore";

export type ThemePreference = "dark" | "light" | "system";

export function systemPrefersDark(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return true;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function readThemePreference(fallbackDark: boolean): ThemePreference {
  const stored = readString("tropos-dark-mode");
  if (stored === "system") return "system";
  if (stored === "true") return "dark";
  if (stored === "false") return "light";
  return fallbackDark ? "dark" : "light";
}
