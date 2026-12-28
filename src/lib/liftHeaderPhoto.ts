/** Keep just the frame of the loaded Home photograph across the programme
 * route's lazy boundary. A cancelled launch must not seed later workouts. */
type LiftFrame = {
  dayName: string;
  src: string;
  position: string;
  rect: DOMRect;
};

let pending: LiftFrame | null = null;

export function rememberLiftPhoto(dayName: string) {
  pending = null;
  const photo = document.querySelector<HTMLImageElement>(
    '[data-hero-sport="lift"] .photo-hero__photo img[data-shown]:not([data-over])'
  );
  if (!photo?.naturalWidth) return;
  const rect = photo.getBoundingClientRect();
  if (
    !rect.width ||
    !rect.height ||
    rect.bottom <= 0 ||
    rect.top >= innerHeight
  )
    return;
  const frame = {
    dayName,
    src: photo.currentSrc || photo.src,
    position: getComputedStyle(photo).objectPosition,
    rect,
  };
  pending = frame;
  setTimeout(() => {
    if (pending === frame) pending = null;
  }, 3000);
}

export function liftPhotoFrame(dayName: string) {
  return pending?.dayName === dayName ? pending : null;
}

export function clearLiftPhoto(frame: LiftFrame) {
  if (pending === frame) pending = null;
}
