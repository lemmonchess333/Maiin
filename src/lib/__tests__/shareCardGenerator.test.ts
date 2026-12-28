import { describe, expect, it, vi } from "vitest";

const toBlob = vi.hoisted(() =>
  vi.fn(async (_node: HTMLElement, _opts: { style: Record<string, string> }) =>
    Promise.resolve(new Blob(["x"], { type: "image/png" }))
  )
);
vi.mock("html-to-image", () => ({ toBlob }));

import { generateShareImage } from "../shareCardGenerator";

describe("the picture of a share card", () => {
  /* Every card is drawn off the screen by its own offset, and the copy the
     picture is taken of keeps it. The browser writes it twice, physical and
     logical, and with either left the file was empty: the card shared from a
     workout, a run, a medal and an anniversary was a blank image. */
  it("brings the card back into its own frame, by both names of the offset", async () => {
    const file = await generateShareImage({} as HTMLElement, {
      format: "square",
      background: "brand",
    });
    expect(file?.name).toBe("tropos-square.png");
    expect(toBlob.mock.calls[0][1].style).toMatchObject({
      position: "relative",
      left: "0",
      top: "0",
      insetInline: "0 auto",
      insetBlock: "0 auto",
    });
  });
});
