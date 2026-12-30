/**
 * A post's photos and maps in a component test: `readActivityMedia` answered
 * without a server, and `blob:<id>` as each image's address, so a test can
 * say which photo is on screen. Use it as
 *
 *   vi.mock("@/lib/activityMedia", async (original) =>
 *     (await import("@/test/activityMedia")).answeredMedia(await original())
 *   );
 */
import type * as ActivityMedia from "@/lib/activityMedia";

/** Ids the server refuses, and every read asked of it. */
export const mediaServer = {
  refused: new Set<string>(),
  asked: [] as (ActivityMedia.ActivityMediaRef & { reportId?: string })[],
  reset() {
    this.refused.clear();
    this.asked = [];
  },
};

export function answeredMedia(actual: typeof ActivityMedia) {
  // jsdom has neither.
  URL.createObjectURL = (image) =>
    `blob:${(image as Blob & { id: string }).id}`;
  URL.revokeObjectURL = () => {};
  return {
    ...actual,
    readActivityMedia: async (
      media: ActivityMedia.ActivityMediaRef,
      reportId?: string
    ) => {
      mediaServer.asked.push(reportId ? { ...media, reportId } : media);
      if (mediaServer.refused.has(media.id))
        throw Object.assign(new Error("refused"), {
          code: "functions/permission-denied",
        });
      return Object.assign(new Blob(), { id: media.id });
    },
  };
}
