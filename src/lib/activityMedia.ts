/**
 * A post's photos and its map, read through the server.
 *
 * A post names each file by a Storage address. Posts made before uploads
 * went through the server hold a link there that opens for anyone, so an
 * address is only ever read here as the file's name: it is never fetched,
 * drawn or passed on. The bytes come from `readActivityMedia`
 * (functions/lib/activityMedia.js), which asks each time whether this
 * account may see the post now.
 */
import { httpsCallable } from "firebase/functions";
import { getFirebaseFunctions } from "./firebaseFunctions";

/** Which file of which post. */
export interface ActivityMediaRef {
  activityId: string;
  kind: "photo" | "map";
  id: string;
}

/** This project's two folders of a post's files, a token or not. */
const ADDRESS =
  /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/adaptive-fitness-af8bb\.(?:firebasestorage\.app|appspot\.com)\/o\/(post-photos|route-maps)%2F[A-Za-z0-9_-]{1,128}%2F([A-Za-z0-9_-]{1,128})%2F([A-Za-z0-9_-]{1,64})\.jpg(?:[?#].*)?$/;

/** The file a post's address names, or null when it is not a post's. */
export function activityMediaRef(url: unknown): ActivityMediaRef | null {
  const match = typeof url === "string" ? ADDRESS.exec(url) : null;
  if (!match) return null;
  const [, folder, activityId, id] = match;
  if (folder === "post-photos")
    return id.length >= 8 ? { activityId, kind: "photo", id } : null;
  return id === "light" || id === "dark"
    ? { activityId, kind: "map", id }
    : null;
}

/** How long a read may take before it counts as dropped. A few are read at
 *  a time (useActivityMedia), so one that never answers would hold up the
 *  rest for the SDK's own 70 seconds. */
const READ_TIMEOUT_MS = 20_000;

/** The file's image, for the account signed in now. `reportId` is a
 *  moderator's read of a reported post's photo. Rejects when it may not be
 *  seen or could not be read. */
export async function readActivityMedia(
  { activityId, kind, id }: ActivityMediaRef,
  reportId?: string
): Promise<Blob> {
  const read = httpsCallable<
    Record<string, string>,
    { base64: string; contentType: string }
  >(
    getFirebaseFunctions(),
    reportId ? "readReportedActivityMedia" : "readActivityMedia",
    { timeout: READ_TIMEOUT_MS }
  );
  const { data } = await read(
    reportId ? { reportId, id } : { activityId, kind, id }
  );
  const bytes = Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: "image/jpeg" });
}
