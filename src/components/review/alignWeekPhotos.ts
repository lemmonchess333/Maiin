import { EASE_MOVE_CSS } from "@/lib/motion";

/**
 * A snap page clips everything inside it. Cross the boundary with a
 * temporary copy of the cover, so scrolling stays native and every
 * thumbnail remains a real link. Only do this while the fan is in view.
 * A detour through a best or a tall page may already have scrolled it away.
 */
export function alignWeekPhotos(strip: HTMLElement) {
  const page = strip.closest("section");
  const track = page?.parentElement;
  const frame = track?.parentElement;
  if (!track || !page || !frame || !strip.animate) return;
  const photos = Array.from(strip.querySelectorAll("img"));
  const fan = track.querySelectorAll<HTMLElement>(".review-covers > span");
  const bounds = frame.getBoundingClientRect();
  const pageX = page.getBoundingClientRect().left;
  const inset = track.getBoundingClientRect().left - bounds.left;

  const stop = photos.map((photo, i) => {
    const delay = i * 55;
    const duration = 550;
    const cover = fan[i];
    if (!cover || cover.querySelector("img")?.src !== photo.src) return;
    const start = cover.getBoundingClientRect();
    const end = photo.getBoundingClientRect();
    if (
      start.right <= bounds.left ||
      start.left >= bounds.right ||
      start.bottom <= bounds.top ||
      start.top >= bounds.bottom ||
      end.bottom <= bounds.top ||
      end.top >= bounds.bottom
    )
      return;
    const copy = photo.cloneNode(false) as HTMLImageElement;
    copy.className =
      "absolute pointer-events-none z-10 max-w-none object-cover object-[50%_27%]";
    copy.setAttribute("aria-hidden", "true");
    if (i === 0) copy.style.zIndex = "11";
    frame.appendChild(copy);
    const flight = copy.animate(
      [
        {
          left:
            start.left -
            bounds.left +
            (start.width - cover.offsetWidth) / 2 +
            "px",
          top:
            start.top -
            bounds.top +
            (start.height - cover.offsetHeight) / 2 +
            "px",
          width: cover.offsetWidth + "px",
          height: cover.offsetHeight + "px",
          transform: getComputedStyle(cover).transform,
          borderRadius: getComputedStyle(cover).borderRadius,
        },
        {
          left: end.left - pageX + inset + "px",
          top: end.top - bounds.top + "px",
          width: end.width + "px",
          height: end.height + "px",
          transform: "none",
          borderRadius: getComputedStyle(photo).borderRadius,
        },
      ],
      { duration, delay, easing: EASE_MOVE_CSS, fill: "both" }
    );
    const hidden = [cover, photo].map((element) =>
      element.animate([{ opacity: 0 }, { opacity: 0 }], duration + delay)
    );
    const remove = () => {
      copy.remove();
      flight.cancel();
      hidden.forEach((animation) => animation.cancel());
    };
    flight.onfinish = remove;
    return remove;
  });
  return () => stop.forEach((remove) => remove?.());
}
