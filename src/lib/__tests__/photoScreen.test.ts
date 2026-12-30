/**
 * The app's side of a photo other people will see (Ship1): the photo itself
 * is sent to be checked, one the server passes may be used, one it refuses
 * rejects with the reason, and one it could not check rejects as a failed
 * upload.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const call = vi.hoisted(() => vi.fn());
vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) => {
    expect(name).toBe("uploadPhoto");
    return call;
  },
}));
const auth = vi.hoisted(() => ({ currentUser: { uid: "u1" } }));
vi.mock("../firebase", () => ({ functions: {}, auth }));

import { AccountChangedError } from "../accountCall";
import {
  PHOTO_REFUSED_MESSAGE,
  PhotoRefusedError,
  uploadCheckedPhoto,
} from "../photoScreen";

const photo = new Blob([new Uint8Array([255, 216, 255])]);

beforeEach(() => {
  call.mockReset();
  auth.currentUser = { uid: "u1" };
});

describe("uploadCheckedPhoto", () => {
  it("sends nothing if someone else signs in while the photo is read", async () => {
    const slow = new Blob([new Uint8Array([255, 216, 255])]);
    slow.arrayBuffer = async () => {
      auth.currentUser = { uid: "u2" };
      return new Uint8Array([255, 216, 255]).buffer;
    };
    await expect(
      uploadCheckedPhoto("u1", { kind: "space" }, slow)
    ).rejects.toBeInstanceOf(AccountChangedError);
    expect(call).not.toHaveBeenCalled();
  });

  it("sends the photo and where it goes, and resolves to where it is kept", async () => {
    const kept = { path: "space-photos/u1/1.jpg", url: "https://x/1.jpg" };
    call.mockResolvedValueOnce({ data: { ok: true, ...kept } });
    await expect(
      uploadCheckedPhoto("u1", { kind: "space" }, photo)
    ).resolves.toEqual(kept);
    expect(call).toHaveBeenCalledWith({
      kind: "space",
      base64: "/9j/",
      expectedUid: "u1",
    });
  });

  it("sends a large photo whole", async () => {
    // Past the most arguments one call takes, so it goes in pieces.
    const bytes = Uint8Array.from({ length: 300_001 }, (_, i) => i % 251);
    call.mockResolvedValueOnce({ data: { ok: true, path: "p", url: "u" } });
    await uploadCheckedPhoto("u1", { kind: "profile" }, new Blob([bytes]));
    const sent = Buffer.from(call.mock.lastCall![0].base64, "base64");
    expect(sent.equals(bytes)).toBe(true);
  });

  it("rejects a refused photo with the reason the app shows", async () => {
    call.mockResolvedValueOnce({ data: { ok: false } });
    const refusal = uploadCheckedPhoto("u1", { kind: "profile" }, photo);
    await expect(refusal).rejects.toBeInstanceOf(PhotoRefusedError);
    await expect(refusal).rejects.toThrow(PHOTO_REFUSED_MESSAGE);
  });

  it("passes on a photo it could not check as a failure, not a refusal", async () => {
    const unavailable = Object.assign(new Error("Couldn’t check"), {
      code: "functions/unavailable",
    });
    call.mockRejectedValueOnce(unavailable);
    await expect(
      uploadCheckedPhoto("u1", { kind: "space" }, photo)
    ).rejects.toBe(unavailable);
  });
});
