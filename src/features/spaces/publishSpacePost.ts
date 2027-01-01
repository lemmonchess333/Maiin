/**
 * Post to a Community Space, or change the words of your own post there.
 *
 * The server writes the post, because anyone signed in can read a Space the
 * moment something lands in it: `publishSpacePostCallable` reads the words
 * first and writes second (functions/lib/spacePostPublish.js). The author's
 * name and photo are the server's to add, from their public profile.
 *
 * The caller names the post (`newSpacePostId`) and sends the same name again
 * when a try gets no answer, so a post that did land is not made twice.
 *
 * An edit goes the same way (`editSpacePostCallable`,
 * functions/lib/spacePostEdit.js): it sends the words the editor opened
 * with, and is refused if the post says something else by then.
 */
import { collection, doc, Timestamp } from "firebase/firestore";
import { callForAccount } from "@/lib/accountCall";
import { db } from "@/lib/firebase";
import type { SpacePostActivitySnapshot, SpacePostDoc } from "./spaceTypes";

export interface SpacePostRequest {
  spaceId: string;
  postId: string;
  title?: string;
  body: string;
  activity?: SpacePostActivitySnapshot;
  photoUrl?: string;
}

/** An id for a new post in the Space, made on the device. */
export function newSpacePostId(spaceId: string): string {
  return doc(collection(db, "spaces", spaceId, "posts")).id;
}

/** Posts as the account `uid`, and as no other (`callForAccount`): a post
 *  waits for its photo first. */
export async function publishSpacePost(uid: string, post: SpacePostRequest) {
  const reply = await callForAccount<
    SpacePostRequest,
    { postId: string; repeated: boolean }
  >(uid, "publishSpacePostCallable", post);
  // Only an acknowledgement of this write can resolve an ambiguous timeout.
  if (reply?.postId !== post.postId || typeof reply.repeated !== "boolean")
    throw new Error("Missing Space post confirmation");
  return reply;
}

export interface SpacePostEdit {
  spaceId: string;
  postId: string;
  body: string;
  /** The words the editor opened with, exactly as the post held them. */
  previousBody: string;
}

/** The words now up, and whether the post reads as edited. */
export interface SpacePostEdited {
  body: string;
  edited: boolean;
}

export function editSpacePost(
  uid: string,
  edit: SpacePostEdit
): Promise<SpacePostEdited> {
  return callForAccount(uid, "editSpacePostCallable", edit);
}

/** The post as an edit leaves it, for a page that already shows it. */
export function withEdit<P extends SpacePostDoc>(
  post: P,
  { body, edited }: SpacePostEdited
): P {
  return {
    ...post,
    body,
    ...(edited ? { editedAt: Timestamp.now() } : {}),
  };
}

/** The post is not what the editor opened with: changed on another device,
 *  or deleted. */
export function isSpacePostStale(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return code === "functions/aborted" || code === "functions/not-found";
}

/** The refusals the server words for the author. */
const REFUSALS = new Set<unknown>([
  "functions/failed-precondition",
  "functions/resource-exhausted",
  "functions/permission-denied",
  "functions/aborted",
  "functions/not-found",
]);

/** A transport failure can arrive after the transaction committed. */
export function postOutcomeUnknown(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return (
    !REFUSALS.has(code) &&
    code !== "functions/invalid-argument" &&
    code !== "functions/unauthenticated"
  );
}

/**
 * What to say when a post or an edit did not go up: the server's own
 * sentence for a refusal, or `failure` for one that may clear.
 */
export function spacePostFailure(err: unknown, failure: string): string {
  const { code, message } = (err ?? {}) as { code?: unknown; message?: string };
  return REFUSALS.has(code) && message ? message : failure;
}
