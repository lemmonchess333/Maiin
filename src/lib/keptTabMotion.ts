import { visualElementStore } from "framer-motion";

/**
 * A tab that comes back comes back as it was left.
 *
 * Layout keeps the five tabs mounted in React's `<Activity>`: a left tab
 * is hidden (`display: none`) with its effects and refs cleaned up, and
 * shown again with them set up. To an animation that reads as a new
 * arrival, and every entrance on the page played again on each visit
 * (owner's recording, 31 December 2026): the water rose from the bottom
 * of its glass, the macro bars grew from nothing, a figure that had
 * rolled once rolled again, and Food's figures were blank for a moment
 * before they faded in.
 *
 * Two things replay them, and each is stopped where it starts:
 *
 * - Motion puts a part that mounts a second time back to the `initial` it
 *   was built with, then animates from there. `leaveAsShown` empties what
 *   it would go back to, as the tab is left.
 * - A CSS animation starts again when its element is drawn again.
 *   `settleArrivals` ends, before the tab is painted, those that had
 *   already played to their end (`notePlayed`).
 *
 * What is new since the last visit still arrives: a day trained since then
 * fills in, a figure that changed rolls to its new value, and a part whose
 * place moved goes there from where it was. Looping animations go on.
 */

/** What Motion holds of a drawn part. `initialValues` is the only field
 *  used, and it is not in the library's types. */
type DrawnPart = { initialValues?: Record<string, unknown> };

/** Each element's CSS animations that have played to their end. */
const played = new WeakMap<Element, Set<string>>();
const playedKey = (name: string, pseudo: string | null) =>
  `${pseudo ?? ""} ${name}`;

/** Call for each `animationend` inside the kept tabs. */
export function notePlayed(event: {
  target: EventTarget | null;
  animationName: string;
  pseudoElement: string;
}): void {
  if (!(event.target instanceof Element)) return;
  const names = played.get(event.target) ?? new Set<string>();
  names.add(playedKey(event.animationName, event.pseudoElement));
  played.set(event.target, names);
}

/** Call as a kept tab is left, with the element that holds it. */
export function leaveAsShown(tab: Element): void {
  for (const element of tab.querySelectorAll("*")) {
    const part = visualElementStore.get(element) as DrawnPart | undefined;
    if (part?.initialValues) part.initialValues = {};
  }
}

/** Call in the layout effect that shows a kept tab again. */
export function settleArrivals(tab: Element): void {
  if (typeof tab.getAnimations !== "function") return;
  for (const animation of tab.getAnimations({ subtree: true })) {
    const name = (animation as Partial<CSSAnimation>).animationName;
    const effect = animation.effect as KeyframeEffect | null;
    if (!name || !effect?.target) continue;
    if (played.get(effect.target)?.has(playedKey(name, effect.pseudoElement)))
      animation.finish();
  }
}
