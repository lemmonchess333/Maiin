/**
 * How much of the app this phone plays as taps and buzzes: the Haptics
 * choice in Units & appearance. It belongs to the phone and not the
 * account, as the ringer switch does, so it is kept here and not on the
 * profile. Everything plays unless the person chose less.
 *
 * "Key moments" is the shapes of their own (`SIGNATURES`: a set logged, a
 * rest over, a split, a new best) and a failure, which can be a run off its
 * route with the phone in a pocket. Presses, ticks and saves are left out.
 */
import { useSyncExternalStore } from "react";
import {
  readString,
  remove,
  subscribeLocalStore,
  writeString,
} from "./localStore";

export type HapticsLevel = "off" | "key" | "all";

/** What is off on this phone: "true" is everything, "taps" everything but
 *  the key moments. Nothing stored is nothing off. */
const KEY = "tropos.haptics.off";

export function hapticsLevel(): HapticsLevel {
  const off = readString(KEY);
  return off === "true" ? "off" : off === "taps" ? "key" : "all";
}

export function setHapticsLevel(level: HapticsLevel): void {
  if (level === "all") remove(KEY);
  else writeString(KEY, level === "off" ? "true" : "taps");
}

/** For the choice itself: `[level, setLevel]`. */
export function useHapticsLevel(): [
  HapticsLevel,
  (level: HapticsLevel) => void,
] {
  return [
    useSyncExternalStore(subscribeLocalStore, hapticsLevel, () => "all"),
    setHapticsLevel,
  ];
}
