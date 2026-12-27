/**
 * Whether this phone plays the app's taps and buzzes: the Haptics switch in
 * Units & appearance. It belongs to the phone and not the account, as the
 * ringer switch does, so it is kept here and not on the profile. On unless
 * the person turned it off.
 */
import { useSyncExternalStore } from "react";
import {
  readString,
  remove,
  subscribeLocalStore,
  writeString,
} from "./localStore";

const KEY = "tropos.haptics.off";

export function hapticsEnabled(): boolean {
  return readString(KEY) !== "true";
}

export function setHapticsEnabled(on: boolean): void {
  if (on) remove(KEY);
  else writeString(KEY, "true");
}

/** For the switch itself: `[on, setOn]`. */
export function useHapticsEnabled(): [boolean, (on: boolean) => void] {
  return [
    useSyncExternalStore(subscribeLocalStore, hapticsEnabled, () => true),
    setHapticsEnabled,
  ];
}
