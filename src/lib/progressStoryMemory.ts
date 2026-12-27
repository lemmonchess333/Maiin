/**
 * The kind of picture Progress's story was last told with on this phone,
 * so the page waits in that picture's shape: the body, unlit, for most
 * people, and a plain stage for someone whose story is a run chart. A
 * runner would otherwise watch a body stand there and turn into a chart on
 * every visit. Nothing kept (a first visit) waits as the body.
 */
import { readString, scopedKey, writeString } from "./localStore";
import type { StoryPicture } from "./progressStory";

const key = (uid: string) => scopedKey("tropos.progress.storyPicture", uid);

/** Whether to wait with the body standing in the picture's place. */
export function storyBodyExpected(uid: string | null | undefined): boolean {
  if (!uid) return true;
  return (readString(key(uid)) ?? "body") === "body";
}

export function keepStoryPicture(
  uid: string,
  kind: StoryPicture["kind"]
): void {
  writeString(key(uid), kind);
}
