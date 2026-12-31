/**
 * Visit-only text. No author data or comment body is copied from a post.
 * Keep the last target per thread, plus a separate draft per reply. Old
 * accounts are isolated by key and sign-out reloads the app.
 */
export interface CommentDraft {
  text: string;
  clientId?: string;
  error?: string;
  parent?: string;
}
const empty: CommentDraft = { text: "" };
const drafts = new Map<string, CommentDraft>();
const active = new Map<string, string>();
const listeners = new Set<() => void>();
export const subscribeDrafts = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const notify = () => listeners.forEach((l) => l());
const key = (thread: string, parent?: string) =>
  JSON.stringify([thread, parent ?? ""]);
export function readDraft(thread: string) {
  return drafts.get(key(thread, active.get(thread))) ?? empty;
}
export function storeDraft(thread: string, draft: CommentDraft) {
  const id = key(thread, draft.parent);
  drafts.set(id, draft);
  notify();
}
export function chooseParent(thread: string, parent?: string) {
  if (parent) {
    active.set(thread, parent);
    if (!drafts.has(key(thread, parent)))
      storeDraft(thread, { text: "", parent });
  } else active.delete(thread);
  notify();
}
export function forgetDraft(thread: string, draft: CommentDraft) {
  const id = key(thread, draft.parent);
  if (drafts.get(id) !== draft) return;
  drafts.delete(id);
  if (active.get(thread) === draft.parent) active.delete(thread);
  notify();
}
export function clearThread(thread: string) {
  for (const [id, draft] of drafts)
    if (id === key(thread, draft.parent)) drafts.delete(id);
  active.delete(thread);
  notify();
}
