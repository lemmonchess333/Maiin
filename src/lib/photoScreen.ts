/**
 * A photo other people will see, checked before it is kept (Ship1).
 *
 * The `uploadPhoto` callable takes the photo itself, has it read for nudity
 * and stores it only if it passes (functions/lib/photoUpload.js), so an
 * unchecked photo never stands where a post or a profile could name it. A
 * refused one is kept nowhere and the app says why. One that could not be
 * checked is not used either: the call throws, and the caller's upload
 * failure handling takes it from there.
 */
import { httpsCallable } from "firebase/functions";
import type { ActivityMediaRef } from "./activityMedia";
import { getFirebaseFunctions } from "./firebaseFunctions";

export const PHOTO_REFUSED_MESSAGE =
  "This photo can’t be used. Photos with nudity aren’t allowed.";

/** The photo was refused as nudity; it is kept nowhere. */
export class PhotoRefusedError extends Error {
  constructor() {
    super(PHOTO_REFUSED_MESSAGE);
    this.name = "PhotoRefusedError";
  }
}

/** Where a photo goes: a post's own photo or map, a Space post, a profile. */
export type PhotoPlace = ActivityMediaRef | { kind: "space" | "profile" };

async function base64Of(photo: Blob): Promise<string> {
  const bytes = new Uint8Array(await photo.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/**
 * Sends a JPEG to be checked and kept. Resolves to the address to store and
 * the file's path, and rejects with `PhotoRefusedError` when it may not be
 * used. A post's address names its file and opens nothing
 * (`useActivityMedia` draws it); a Space's or a profile's is a link.
 */
export async function uploadCheckedPhoto(
  place: PhotoPlace,
  photo: Blob
): Promise<{ url: string; path: string }> {
  const upload = httpsCallable<
    PhotoPlace & { base64: string },
    { ok: false } | { ok: true; url: string; path: string }
  >(getFirebaseFunctions(), "uploadPhoto");
  const { data } = await upload({ ...place, base64: await base64Of(photo) });
  if (!data.ok) throw new PhotoRefusedError();
  return { url: data.url, path: data.path };
}
