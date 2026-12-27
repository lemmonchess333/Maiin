/** Licensed welcome portraits. Sources and framing are in src/assets/welcome. */
import sprint from "@/assets/welcome/welcome-1-sprint.webp";
import squat from "@/assets/welcome/welcome-2-squat.webp";
import crew from "@/assets/welcome/welcome-3-crew.webp";
import overhead from "@/assets/welcome/welcome-4-overhead.webp";
import underpass from "@/assets/welcome/welcome-5-underpass.webp";
import friends from "@/assets/home/daylight/run-street-crew.webp";

const studio = { src: sprint, focus: "50% 15%" };
const gym = { src: squat, focus: "50% 40%" };
const street = { src: crew, focus: "50% 45%" };
const night = { src: crew, focus: "50% var(--welcome-crew-y, 45%)" };
const press = { src: overhead, focus: "50% 35%" };
const bridge = { src: underpass, focus: "50% 25%" };
const daylight = { src: friends, focus: "26% 50%" };

/** The wide website strip keeps the original five. */
export const WELCOME_PHOTOS = [studio, gym, street, press, bridge] as const;

const darkPhotos = [night, press, bridge, gym, studio] as const;
const lightPhotos = [daylight, gym, bridge, press, studio] as const;
const nightFallback = WELCOME_PHOTOS.filter((shot) => shot.src !== crew);

export function welcomeSequence(dark: boolean, groupOpening: boolean) {
  if (!groupOpening) return dark ? nightFallback : WELCOME_PHOTOS;
  return dark ? darkPhotos : lightPhotos;
}

export const WELCOME_PHOTO_HOLD_MS = 4500;
