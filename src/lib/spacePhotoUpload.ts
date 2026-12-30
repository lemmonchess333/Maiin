/**
 * Space post photo upload (Spc1 PR4 — the operator's Runna-parity
 * amendment: "post in these spaces with photos of yourself").
 *
 * Mirrors foodPhotoStore's pipeline (decode → downscale to 1280px
 * longest edge via <img> + canvas for WKWebView compatibility →
 * JPEG re-encode → upload; the shared `encodeJpeg`, which also
 * leaves the photo's EXIF, its location included, behind) but takes a
 * picker File instead of a base64 capture, and — unlike the diary — the
 * photo here is CORE post content, so failures REJECT (the composer
 * keeps the sheet open and tells the user) rather than resolving null.
 *
 * The server checks it and keeps it at space-photos/{uid}/{name}.jpg
 * (`uploadCheckedPhoto`; 2 MB at most, and the re-encode lands at about
 * 1 MB). It is swept by the account-deletion executor's prefix cleanup
 * (inventory: spacePhotosStorage).
 */
import { encodeJpeg } from "./imageEncode";
import { uploadCheckedPhoto } from "./photoScreen";

const MAX_EDGE_PX = 1280;
const JPEG_QUALITY = 0.8;
const UPLOAD_CEILING_MS = 30_000;

/**
 * Upload a post photo of the account `uid`; resolves to its link. THROWS on
 * failure — the composer surfaces the error and keeps the draft.
 */
export async function uploadSpacePostPhoto(
  uid: string,
  file: File
): Promise<string> {
  const work = (async () => {
    const { blob } = await encodeJpeg(file, {
      maxEdge: MAX_EDGE_PX,
      quality: JPEG_QUALITY,
    });
    return (await uploadCheckedPhoto(uid, { kind: "space" }, blob)).url;
  })();
  const ceiling = new Promise<never>((_, reject) =>
    setTimeout(
      () => reject(new Error("photo upload timed out")),
      UPLOAD_CEILING_MS
    )
  );
  return Promise.race([work, ceiling]);
}
