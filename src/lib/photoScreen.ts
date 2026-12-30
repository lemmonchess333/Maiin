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
import { assertAccount, callForAccount } from "./accountCall";
import type { ActivityMediaRef } from "./activityMedia";
import type { RouteCoordinate } from "./routeSegments";

export const PHOTO_REFUSED_MESSAGE =
  "This photo can’t be used. Photos with nudity aren’t allowed.";

/** The photo was refused as nudity; it is kept nowhere. */
export class PhotoRefusedError extends Error {
  constructor() {
    super(PHOTO_REFUSED_MESSAGE);
    this.name = "PhotoRefusedError";
  }
}

/** Where a photo goes: a post's own photo or map, a Space post, a profile.
 *  A map comes with the line it was drawn from, which the server holds to
 *  the author's privacy settings before it keeps the picture. */
export type PhotoPlace =
  | (ActivityMediaRef & { kind: "photo" })
  | (ActivityMediaRef & { kind: "map"; line: readonly RouteCoordinate[] })
  | { kind: "space" | "profile" };

async function base64Of(photo: Blob): Promise<string> {
  const bytes = new Uint8Array(await photo.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/**
 * Sends a JPEG of the account `uid` to be checked and kept. Resolves to the address to store and
 * the file's path, and rejects with `PhotoRefusedError` when it may not be
 * used. A post's address names its file and opens nothing
 * (`useActivityMedia` draws it); a Space's or a profile's is a link.
 * Rejects with `AccountChangedError` once `uid` is not signed in.
 */
export async function uploadCheckedPhoto(
  uid: string,
  place: PhotoPlace,
  photo: Blob
): Promise<{ url: string; path: string }> {
  // Not worth reading for an account that has gone.
  assertAccount(uid);
  const data = await callForAccount<
    PhotoPlace & { base64: string },
    { ok: false } | { ok: true; url: string; path: string }
  >(uid, "uploadPhoto", { ...place, base64: await base64Of(photo) });
  if (!data.ok) throw new PhotoRefusedError();
  return { url: data.url, path: data.path };
}
