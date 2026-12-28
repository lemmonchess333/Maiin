import type { MouseEvent } from "react";

/** Only a tap on a loaded race photo can seed the transition. A direct
 * visit, a new tab or a later visit gets the normal ticket opening. */
type Cover = { src: string; rect: DOMRect; at: number };
let pending: Cover | undefined;

export function rememberRaceCover(
  event: MouseEvent<HTMLAnchorElement | HTMLButtonElement>
) {
  pending = undefined;
  if (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.defaultPrevented
  )
    return;
  const image = event.currentTarget.querySelector("img");
  if (!image?.naturalWidth) return;
  const rect = image.getBoundingClientRect();
  if (
    !rect.width ||
    !rect.height ||
    rect.bottom <= 0 ||
    rect.top >= innerHeight
  )
    return;
  pending = {
    src: image.getAttribute("src") ?? "",
    rect,
    at: performance.now(),
  };
}

export function raceCoverOrigin(src: string | null) {
  return pending && pending.src === src && performance.now() - pending.at < 2000
    ? pending.rect
    : null;
}

export function releaseRaceCover(origin: DOMRect | null) {
  if (pending?.rect === origin) pending = undefined;
}
