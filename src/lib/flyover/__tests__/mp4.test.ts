import { describe, expect, it } from "vitest";
import { mp4Of, type FilmSample } from "../mp4";

/** An MP4 read back: what is in it, and where. */
interface Box {
  type: string;
  at: number;
  body: DataView;
  inside: Box[];
}
const HOLDERS = ["moov", "trak", "mdia", "minf", "stbl", "dinf", "edts"];

function boxesIn(view: DataView, from = 0): Box[] {
  const boxes: Box[] = [];
  let at = 0;
  while (at < view.byteLength) {
    const size = view.getUint32(at);
    expect(size).toBeGreaterThanOrEqual(8);
    const type = String.fromCharCode(
      ...[4, 5, 6, 7].map((i) => view.getUint8(at + i))
    );
    const body = new DataView(view.buffer, view.byteOffset + at + 8, size - 8);
    boxes.push({
      type,
      at: from + at,
      body,
      inside: HOLDERS.includes(type) ? boxesIn(body, from + at + 8) : [],
    });
    at += size;
  }
  // Every byte belongs to a box.
  expect(at).toBe(view.byteLength);
  return boxes;
}

function find(boxes: Box[], ...path: string[]): Box {
  const [type, ...rest] = path;
  const box = boxes.find((b) => b.type === type);
  if (!box) throw new Error(`no ${type}`);
  return rest.length > 0 ? find(box.inside, ...rest) : box;
}

/** The numbers of a table, `each` to a row, after its version and count. */
function rows({ body }: Box, each: number): number[][] {
  const count = body.getUint32(4);
  expect(body.byteLength).toBe(8 + count * each * 4);
  return Array.from({ length: count }, (_, i) =>
    Array.from({ length: each }, (_, k) =>
      body.getUint32(8 + (i * each + k) * 4)
    )
  );
}

const FPS = 30;
const frame = (i: number, length = 5 + i): FilmSample => ({
  data: new Uint8Array(length).fill(i + 1),
  key: i % 4 === 0,
  atUs: Math.round((i * 1e6) / FPS),
});
const inOrder = Array.from({ length: 10 }, (_, i) => frame(i));
const config = new Uint8Array([1, 66, 224, 40, 255, 225]);

async function made(samples: readonly FilmSample[]) {
  const blob = mp4Of({ width: 1080, height: 1920, fps: FPS, config, samples });
  expect(blob.type).toBe("video/mp4");
  const bytes = await blob.arrayBuffer();
  const boxes = boxesIn(new DataView(bytes));
  return {
    bytes: new Uint8Array(bytes),
    boxes,
    table: (...path: string[]) =>
      find(boxes, "moov", "trak", "mdia", "minf", "stbl", ...path),
  };
}

describe("the film's file", () => {
  it("has its index before its pictures, for a chat that plays it early", async () => {
    const { boxes } = await made(inOrder);
    expect(boxes.map(({ type }) => type)).toEqual(["ftyp", "moov", "mdat"]);
  });

  it("holds every frame, each a thirtieth of a second", async () => {
    const { boxes, table } = await made(inOrder);
    const clock = find(boxes, "moov", "trak", "mdia", "mdhd").body;
    const [[count, tick]] = rows(table("stts"), 2);
    expect(count).toBe(10);
    expect(clock.getUint32(12) / tick).toBe(FPS);
    // The whole track is as long as its frames.
    expect(clock.getUint32(16)).toBe(10 * tick);
    // Frames in the order they are shown in need no other table.
    expect(() => table("ctts")).toThrow();
  });

  it("says where each frame is, and which can be started from", async () => {
    const { bytes, boxes, table } = await made(inOrder);
    const sizes = table("stsz").body;
    expect(sizes.getUint32(8)).toBe(10);
    let at = table("stco").body.getUint32(8);
    expect(at).toBe(find(boxes, "mdat").at + 8);
    for (const [i, { data }] of inOrder.entries()) {
      const size = sizes.getUint32(12 + i * 4);
      expect([...bytes.slice(at, at + size)]).toEqual([...data]);
      at += size;
    }
    expect(at).toBe(bytes.length);
    expect(rows(table("stss"), 1).flat()).toEqual([1, 5, 9]);
  });

  it("is the size it was drawn at, in the colours of a screen", async () => {
    const { table } = await made(inOrder);
    const { body } = table("stsd");
    const text = String.fromCharCode(
      ...new Uint8Array(body.buffer, body.byteOffset, body.byteLength)
    );
    const avc1 = text.indexOf("avc1");
    expect(body.getUint16(avc1 + 28)).toBe(1080);
    expect(body.getUint16(avc1 + 30)).toBe(1920);
    const at = text.indexOf("avcC") + 4;
    expect(
      [...text.slice(at, at + config.length)].map((c) => c.charCodeAt(0))
    ).toEqual([...config]);
    const colr = text.indexOf("colrnclx") + 8;
    // BT.709, each of the three.
    expect([0, 2, 4].map((k) => body.getUint16(colr + k))).toEqual([1, 1, 1]);
    expect(body.getUint8(colr + 6)).toBe(0);
  });

  it("says the colours the encoder says it used", async () => {
    const file = mp4Of({
      width: 720,
      height: 1280,
      fps: 30,
      config,
      colour: {
        primaries: "bt709",
        transfer: "iec61966-2-1",
        matrix: "smpte170m",
        fullRange: true,
      },
      samples: [frame(0)],
    });
    const body = new DataView(await file.arrayBuffer());
    const at =
      String.fromCharCode(...new Uint8Array(body.buffer)).indexOf("colrnclx") +
      8;
    expect([0, 2, 4].map((k) => body.getUint16(at + k))).toEqual([1, 13, 6]);
    expect(body.getUint8(at + 6)).toBe(0x80);
  });

  it("shows frames that come out of order at their own times", async () => {
    // As an encoder that looks ahead hands them over: 0 3 1 2 4.
    const order = [0, 3, 1, 2, 4];
    const { boxes, table } = await made(order.map((i) => frame(i)));
    const [[, tick]] = rows(table("stts"), 2);
    // How long after its place in the file each is shown.
    const waits = rows(table("ctts"), 2).map(([, wait]) => wait);
    const shown = order.map((_, i) => i * tick + waits[i]);
    const first = Math.min(...shown);
    expect(shown.map((at) => (at - first) / tick)).toEqual(order);
    // And the wait of the first is taken off the whole.
    const edit = find(boxes, "moov", "trak", "edts", "elst").body;
    expect(edit.getUint32(12)).toBe(first);
  });
});
