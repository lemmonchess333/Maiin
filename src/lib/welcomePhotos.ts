/**
 * The welcome screen's photographs and how long each holds
 * (`WelcomePhotos.tsx`; the files and their rules are in src/assets/welcome).
 */
import sprint from "@/assets/welcome/welcome-1-sprint.webp";
import squat from "@/assets/welcome/welcome-2-squat.webp";
import crew from "@/assets/welcome/welcome-3-crew.webp";
import overhead from "@/assets/welcome/welcome-4-overhead.webp";
import underpass from "@/assets/welcome/welcome-5-underpass.webp";

/**
 * The welcome's photographs, in the order they play: running and lifting
 * in turn, women and men (owner, 2026-11-12; src/assets/welcome/README.md).
 * Two were replaced on 30 November 2026 (owner), so the five read as one
 * set: a barbell held overhead in a dark gym for a pull-up against a pale
 * wall, and a man running under concrete beams for a runner against a
 * saturated blue sky, which had three times the others' colour.
 *
 * `focus` is the photograph's `object-position`. Each file is 9:19.5, the
 * shape of a full-screen iPhone, so a tall phone shows all of it; a
 * shorter screen (an iPhone SE is 9:16) keeps less of the height, and the
 * focus chooses which part, so the face stays between the name at the top
 * and the headline, which sits at about half a short screen's height.
 */
export const WELCOME_PHOTOS: readonly { src: string; focus: string }[] = [
  { src: sprint, focus: "50% 15%" },
  { src: squat, focus: "50% 40%" },
  { src: crew, focus: "50% 45%" },
  { src: overhead, focus: "50% 35%" },
  { src: underpass, focus: "50% 25%" },
];

/** How long each photograph holds before the next fades in. */
export const WELCOME_PHOTO_HOLD_MS = 4500;
