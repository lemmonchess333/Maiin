/**
 * A post's photo or map as a screen draws it: held in memory while shown,
 * shared by everything showing it, asked for again next time, and dropped
 * the moment the account changes.
 */
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({
  uid: "reader" as string | null,
  read: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ useUid: () => H.uid }));
vi.mock("@/lib/activityMedia", async (original) => ({
  ...(await original<object>()),
  readActivityMedia: H.read,
}));

import { restoreRealTimers } from "@/test/fakeTimers";
import { useActivityMedia } from "../useActivityMedia";

const url = (id: string) =>
  `https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.appspot.com/o/post-photos%2Fauthor%2Fpost-1%2F${id}.jpg?alt=media&token=t`;
const PHOTO = url("Photo00001");

let made = 0;
/** Each read's answer, given by the test. */
let answers: {
  give: (image: Blob) => void;
  /** Not allowed to see it. */
  refuse: () => void;
  /** Lost on the way, by the network or the server. */
  drop: () => void;
}[] = [];
const settle = (change: () => void) =>
  act(async () => {
    change();
  });
const show = (address: string | null = PHOTO, reportId?: string) =>
  renderHook(({ at }) => useActivityMedia(at, reportId), {
    initialProps: { at: address },
  });

beforeEach(() => {
  H.uid = "reader";
  made = 0;
  answers = [];
  H.read.mockReset().mockImplementation(
    () =>
      new Promise<Blob>((give, refuse) => {
        const fail = (code: string) => () =>
          refuse(Object.assign(new Error("no"), { code }));
        answers.push({
          give,
          refuse: fail("functions/permission-denied"),
          drop: fail("functions/unavailable"),
        });
      })
  );
  URL.createObjectURL = vi.fn(() => `blob:${++made}`);
  URL.revokeObjectURL = vi.fn();
});
afterEach(async () => {
  cleanup();
  // A read still out holds its place among the six for the next test.
  await settle(() => answers.forEach(({ refuse }) => refuse()));
  vi.unstubAllGlobals();
});

describe("useActivityMedia", () => {
  it("has nothing to draw until the image is in, then the image", async () => {
    const { result } = show();
    expect(result.current).toMatchObject({ src: undefined, failed: false });
    await settle(() => answers[0].give(new Blob()));
    expect(result.current).toMatchObject({ src: "blob:1", failed: false });
  });

  it("says it failed when refused, when the bytes are no image, and for an address that is not a post's file", async () => {
    const refused = show();
    await settle(() => answers[0].refuse());
    expect(refused.result.current).toMatchObject({
      src: undefined,
      failed: true,
    });
    refused.unmount();

    const broken = show();
    await settle(() => answers[1].give(new Blob()));
    await settle(() => broken.result.current.onError());
    expect(broken.result.current).toMatchObject({
      src: undefined,
      failed: true,
    });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:1");

    expect(show("https://example.com/x.jpg").result.current.failed).toBe(true);
    expect(show(null).result.current.failed).toBe(false);
    expect(H.read).toHaveBeenCalledTimes(2);
  });

  it("is one read for all that show it, there at once for the next, and let go by the last", async () => {
    const tile = show();
    await settle(() => answers[0].give(new Blob()));
    const drawn: (string | undefined)[] = [];
    function Viewer() {
      drawn.push(useActivityMedia(PHOTO).src);
      return null;
    }
    const viewer = render(<Viewer />);
    // On its first draw, so the viewer never opens empty.
    expect(drawn[0]).toBe("blob:1");
    expect(H.read).toHaveBeenCalledOnce();
    tile.unmount();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    viewer.unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:1");

    // Nothing was kept: shown again, the server is asked again.
    expect(show().result.current.src).toBeUndefined();
    expect(H.read).toHaveBeenCalledTimes(2);
  });

  it("makes no image of bytes that come after it has gone", async () => {
    show().unmount();
    await settle(() => answers[0].give(new Blob()));
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("drops it on sign-out, and late bytes never reach the next account", async () => {
    const { result, rerender } = show();
    await settle(() => answers[0].give(new Blob()));
    H.uid = null;
    rerender({ at: PHOTO });
    expect(result.current.src).toBeUndefined();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:1");
    expect(H.read).toHaveBeenCalledOnce();

    H.uid = "reader";
    rerender({ at: PHOTO });
    H.uid = "someone-else";
    rerender({ at: PHOTO });
    expect(H.read).toHaveBeenCalledTimes(3);
    await settle(() => answers[1].give(new Blob()));
    expect(result.current.src).toBeUndefined();
    await settle(() => answers[2].give(new Blob()));
    expect(result.current.src).toBe("blob:2");
  });

  it("never shows one photo in another's place", async () => {
    const { result, rerender } = show();
    await settle(() => answers[0].give(new Blob()));
    rerender({ at: url("Photo00002") });
    expect(result.current.src).toBeUndefined();
    await settle(() => answers[1].give(new Blob()));
    expect(result.current.src).toBe("blob:2");
  });

  it("keeps a moderator's read apart from a reader's", async () => {
    show();
    show(PHOTO, "r1");
    expect(H.read.mock.calls.map(([, reportId]) => reportId)).toEqual([
      undefined,
      "r1",
    ]);
  });

  it("reads six at a time, in order, and passes over one that has left", async () => {
    const tiles = Array.from({ length: 9 }, (_, i) =>
      show(url(`Photo0001${i}`))
    );
    const asked = () => H.read.mock.calls.map(([media]) => media.id);
    expect(asked()).toEqual(
      ["0", "1", "2", "3", "4", "5"].map((n) => `Photo0001${n}`)
    );
    tiles[6].unmount();
    await settle(() => answers[0].give(new Blob()));
    expect(asked().slice(6)).toEqual(["Photo00017"]);
    // One that leaves while it is read gives its place up when it ends.
    tiles[1].unmount();
    await settle(() => answers[1].refuse());
    expect(asked().slice(6)).toEqual(["Photo00017", "Photo00018"]);
    await settle(() =>
      answers.slice(2).forEach(({ give }) => give(new Blob()))
    );
    expect(tiles[8].result.current.src).toBeTruthy();
  });

  it("asks once more for one that was dropped, and never for one refused", async () => {
    vi.useFakeTimers();
    try {
      const { result } = show();
      await settle(() => answers[0].drop());
      expect(result.current).toMatchObject({ src: undefined, failed: false });
      expect(H.read).toHaveBeenCalledOnce();
      await act(() => vi.advanceTimersByTimeAsync(1500));
      expect(H.read).toHaveBeenCalledTimes(2);
      await settle(() => answers[1].give(new Blob()));
      expect(result.current).toMatchObject({ src: "blob:1", failed: false });

      const other = show(url("Photo00002"));
      await settle(() => answers[2].refuse());
      expect(other.result.current.failed).toBe(true);
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(H.read).toHaveBeenCalledTimes(3);
    } finally {
      await restoreRealTimers();
    }
  });

  it("asks again for a dropped one when the connection is back, while it is shown", async () => {
    vi.useFakeTimers();
    try {
      const { result, unmount } = show();
      const dropTwice = async (first: number) => {
        await settle(() => answers[first].drop());
        await act(() => vi.advanceTimersByTimeAsync(1500));
        await settle(() => answers[first + 1].drop());
      };
      await dropTwice(0);
      expect(result.current.failed).toBe(true);
      await settle(() => window.dispatchEvent(new Event("online")));
      expect(H.read).toHaveBeenCalledTimes(3);
      await dropTwice(2);
      await settle(() => window.dispatchEvent(new Event("online")));
      await settle(() => answers[4].give(new Blob()));
      expect(result.current).toMatchObject({ src: "blob:1", failed: false });
      await settle(() => window.dispatchEvent(new Event("online")));
      expect(H.read).toHaveBeenCalledTimes(5);
      unmount();

      const gone = show();
      await dropTwice(5);
      gone.unmount();
      await settle(() => window.dispatchEvent(new Event("online")));
      expect(H.read).toHaveBeenCalledTimes(7);
    } finally {
      await restoreRealTimers();
    }
  });

  it("waits until its box is near the screen", async () => {
    let near!: (seen: boolean) => void;
    const disconnect = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(
          told: (entries: { isIntersecting: boolean }[]) => void,
          options: { rootMargin: string }
        ) {
          expect(options.rootMargin).toBe("600px 0px");
          near = (seen) => told([{ isIntersecting: seen }]);
        }
        observe() {}
        disconnect = disconnect;
      }
    );
    function Box() {
      const { ref } = useActivityMedia(PHOTO);
      return <div ref={ref} />;
    }
    render(<Box />);
    await settle(() => near(false));
    expect(H.read).not.toHaveBeenCalled();
    await settle(() => near(true));
    expect(H.read).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalled();
  });
});
