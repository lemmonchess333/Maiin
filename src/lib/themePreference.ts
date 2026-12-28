import { readString, remove, writeString } from "@/lib/localStore";

/**
 * Which theme the app is drawn in.
 *
 * The account holds the choice: `darkMode` true or false once a person has
 * picked one, and no field at all while they follow their phone, which is
 * how every account starts. This device keeps a copy under `THEME_KEY`, for
 * `public/init.js`: it paints the first frame before the account is read.
 */
export type ThemePreference = "dark" | "light" | "system";

const THEME_KEY = "tropos-dark-mode";

/** The phone's own setting. Dark where the browser cannot say, as init.js. */
function systemPrefersDark(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return true;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/** The choice an account's `darkMode` stands for. */
export function themeOf(darkMode: boolean | undefined): ThemePreference {
  if (darkMode === undefined) return "system";
  return darkMode ? "dark" : "light";
}

function draw(theme: ThemePreference): void {
  document.documentElement.classList.toggle(
    "dark",
    theme === "system" ? systemPrefersDark() : theme === "dark"
  );
}

/** Draw a choice now, and have the next cold start open in it. */
export function applyTheme(theme: ThemePreference): void {
  draw(theme);
  writeString(THEME_KEY, theme === "system" ? theme : String(theme === "dark"));
}

/** Nobody is signed in: no choice of the last person's stays behind, and
 *  the screens follow the phone. */
export function forgetTheme(): void {
  remove(THEME_KEY);
  draw("system");
}

/** Turn with the phone while no theme is picked: at sunset, or when it is
 *  switched in Control Centre. Returns the unsubscribe. */
export function followPhoneTheme(): () => void {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const query = window.matchMedia("(prefers-color-scheme: dark)");
  const turn = () => {
    const stored = readString(THEME_KEY);
    if (stored !== "true" && stored !== "false") draw("system");
  };
  query.addEventListener?.("change", turn);
  return () => query.removeEventListener?.("change", turn);
}
