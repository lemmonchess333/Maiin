/**
 * What the server stores for a post's photo or map is what the app reads
 * back as that file, and neither takes anything else
 * (functions/lib/activityMedia.js, src/lib/activityMedia.ts).
 */
import { createRequire } from "node:module";
import { beforeEach, describe, expect, it, vi } from "vitest";

const call = vi.hoisted(() => vi.fn());
vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) => (data: unknown) =>
    call(name, data),
}));

import { activityMediaRef, readActivityMedia } from "../activityMedia";
import { newPostPhotoId, postPhotosOf } from "../postPhotos";
import { hasRouteMap } from "@/components/social/routeMapSrc";

const { mediaAddress, mediaPath, namesMedia, normaliseMediaRequest } =
  createRequire(import.meta.url)("../../../functions/lib/activityMedia.js");
const BUCKETS = [
  "adaptive-fitness-af8bb.firebasestorage.app",
  "adaptive-fitness-af8bb.appspot.com",
];
/** What an address looked like before uploads went through the server. */
const OLD = ["?alt=media&token=t", "#x"];

describe("the address of a post's file", () => {
  it.each(BUCKETS)("is one file to the app and the server (%s)", (bucket) => {
    for (const media of [
      { activityId: "post-1", kind: "photo" as const, id: newPostPhotoId() },
      { activityId: "post-1", kind: "map" as const, id: "light" },
      { activityId: "post-1", kind: "map" as const, id: "dark" },
    ]) {
      const path = mediaPath("author", media);
      const address = mediaAddress(bucket, path);
      for (const url of [address, ...OLD.map((end) => address + end)]) {
        expect(activityMediaRef(url)).toEqual(media);
        expect(namesMedia(url, path)).toBe(true);
      }
      expect(normaliseMediaRequest(activityMediaRef(address))).toEqual(media);
    }
  });

  it("without a token is still a photo and a map the card draws", () => {
    const photo = { activityId: "post-1", kind: "photo", id: "Photo00001" };
    const url = mediaAddress(BUCKETS[0], mediaPath("author", photo));
    expect(postPhotosOf([{ id: photo.id, url, w: 4, h: 3 }])).toHaveLength(1);
    const [light, dark] = ["light", "dark"].map((id) =>
      mediaAddress(
        BUCKETS[0],
        mediaPath("author", { ...photo, kind: "map", id })
      )
    );
    expect(hasRouteMap({ light, dark })).toBe(true);
  });

  it("is nothing else's", () => {
    const path = "post-photos/author/post-1/Photo00001.jpg";
    const own = mediaAddress(BUCKETS[0], path) as string;
    for (const url of [
      own.replace("adaptive-fitness-af8bb", "someone-else"),
      own.replace("firebasestorage.googleapis.com", "example.com"),
      own.replace("post-photos", "space-photos"),
      own.replace("Photo00001", "Photo00001%2Fmore"),
      own.replace(".jpg", ".png"),
      `x${own}`,
    ]) {
      expect(activityMediaRef(url), url).toBeNull();
      expect(namesMedia(url, path), url).toBe(false);
    }
    for (const value of [null, undefined, 7, {}, ""])
      expect(activityMediaRef(value)).toBeNull();
  });
});

describe("readActivityMedia", () => {
  const media = { activityId: "post-1", kind: "photo", id: "Photo00001" };
  const url = `${mediaAddress(BUCKETS[0], mediaPath("author", media))}?alt=media&token=secret`;
  beforeEach(() => {
    call.mockResolvedValue({
      data: { base64: "/9j/", contentType: "image/jpeg" },
    });
  });

  it("sends the file's name and never the stored link, and answers with its bytes", async () => {
    const image = await readActivityMedia(activityMediaRef(url)!);
    expect(call.mock.lastCall).toEqual(["readActivityMedia", media]);
    expect(image.type).toBe("image/jpeg");
    expect([...new Uint8Array(await image.arrayBuffer())]).toEqual([
      255, 216, 255,
    ]);
  });

  it("asks through the report for a moderator, naming the photo alone", async () => {
    await readActivityMedia(activityMediaRef(url)!, "r1");
    expect(call.mock.lastCall).toEqual([
      "readReportedActivityMedia",
      { reportId: "r1", id: "Photo00001" },
    ]);
  });
});
