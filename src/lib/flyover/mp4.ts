/**
 * The film as a file: an MP4 with one H.264 track in it and nothing else.
 * `VideoEncoder` gives compressed frames and no file to put them in, and a
 * library that writes any kind of file is thirty times the size of the one
 * kind there is here. Its index goes before its pictures, so a chat can
 * play it before all of it has come.
 */

/** One compressed frame. */
export interface FilmSample {
  data: Uint8Array<ArrayBuffer>;
  /** It needs none of the frames before it. */
  key: boolean;
  /** When it is shown, microseconds. */
  atUs: number;
}

export interface FilmTrack {
  width: number;
  height: number;
  fps: number;
  /** What a player needs to start: the encoder's own `avcC`. */
  config: Uint8Array;
  /** What the encoder made of the canvas's colours, where it says. */
  colour?: VideoColorSpaceInit | null;
  /** In the order the encoder gave them. */
  samples: readonly FilmSample[];
}

/** A frame's length in the file's own clock, which is this many times finer
 *  than its frames. */
const TICK = 512;

type Bytes = readonly number[];
const text = (s: string): Bytes => [...s].map((c) => c.charCodeAt(0));
const u16 = (n: number): Bytes => [(n >> 8) & 255, n & 255];
const u32 = (n: number): Bytes => [
  (n >>> 24) & 255,
  (n >>> 16) & 255,
  (n >>> 8) & 255,
  n & 255,
];
const none = (n: number): Bytes => new Array<number>(n).fill(0);
const box = (type: string, ...parts: Bytes[]): Bytes => {
  const body = parts.flat();
  return [...u32(body.length + 8), ...text(type), ...body];
};
/** A box with a version, always 0 here, and its flags. */
const table = (type: string, flags: number, ...parts: Bytes[]) =>
  box(type, u32(flags), ...parts);

const ONE = 0x10000;
/** The picture as it is: not turned, not stretched. */
const UPRIGHT = [ONE, 0, 0, 0, ONE, 0, 0, 0, 0x40000000].flatMap(u32);
/** The three of H.273's tables by the names a browser has for them. */
const CODES: Record<string, number> = {
  bt709: 1,
  bt470bg: 5,
  smpte170m: 6,
  "iec61966-2-1": 13,
};
const BT709 = CODES.bt709;

function colours({ colour }: FilmTrack): Bytes {
  const code = (name?: string | null) => u16(CODES[name ?? ""] ?? BT709);
  return box(
    "colr",
    text("nclx"),
    code(colour?.primaries),
    code(colour?.transfer),
    code(colour?.matrix),
    [colour?.fullRange ? 0x80 : 0]
  );
}

function picture(track: FilmTrack): Bytes {
  const { width, height, config } = track;
  const perInch = u32(72 * ONE);
  return box(
    "avc1",
    none(6),
    u16(1),
    none(16),
    u16(width),
    u16(height),
    perInch,
    perInch,
    none(4),
    u16(1),
    none(32),
    u16(24),
    [255, 255],
    box("avcC", [...config]),
    colours(track)
  );
}

function index(track: FilmTrack, picturesAt: number): Bytes {
  const { width, height, fps, samples } = track;
  const clock = fps * TICK;
  const length = samples.length * TICK;
  // An encoder may hand frames over out of the order they are shown in, so
  // each one's place is its rank by time.
  const rank = new Map(
    [...samples].sort((a, b) => a.atUs - b.atUs).map((s, i) => [s, i])
  );
  const early = samples.map((s, i) => rank.get(s)! - i);
  const wait = Math.max(...early.map((by) => -by));
  const keys = samples.flatMap(({ key }, i) => (key ? [i + 1] : []));
  return box(
    "moov",
    table(
      "mvhd",
      0,
      none(8),
      u32(clock),
      u32(length),
      u32(ONE),
      u16(0x100),
      none(10),
      UPRIGHT,
      none(24),
      u32(2)
    ),
    box(
      "trak",
      table(
        "tkhd",
        3,
        none(8),
        u32(1),
        none(4),
        u32(length),
        none(16),
        UPRIGHT,
        u32(width * ONE),
        u32(height * ONE)
      ),
      wait > 0
        ? box(
            "edts",
            table("elst", 0, u32(1), u32(length), u32(wait * TICK), u32(ONE))
          )
        : [],
      box(
        "mdia",
        table(
          "mdhd",
          0,
          none(8),
          u32(clock),
          u32(length),
          u16(0x55c4),
          none(2)
        ),
        table("hdlr", 0, none(4), text("vide"), none(12), text("Video"), [0]),
        box(
          "minf",
          table("vmhd", 1, none(8)),
          box("dinf", table("dref", 0, u32(1), table("url ", 1))),
          box(
            "stbl",
            table("stsd", 0, u32(1), picture(track)),
            table("stts", 0, u32(1), u32(samples.length), u32(TICK)),
            wait > 0
              ? table(
                  "ctts",
                  0,
                  u32(samples.length),
                  early.flatMap((by) => [...u32(1), ...u32((by + wait) * TICK)])
                )
              : [],
            table("stss", 0, u32(keys.length), keys.flatMap(u32)),
            // All of them in one run, starting at the one place given.
            table("stsc", 0, u32(1), u32(1), u32(samples.length), u32(1)),
            table(
              "stsz",
              0,
              none(4),
              u32(samples.length),
              samples.flatMap(({ data }) => u32(data.byteLength))
            ),
            table("stco", 0, u32(1), u32(picturesAt))
          )
        )
      )
    )
  );
}

export function mp4Of(track: FilmTrack): Blob {
  const { samples } = track;
  const kind = box("ftyp", text("isom"), u32(512), text("isomiso2avc1mp41"));
  const picturesAt = kind.length + index(track, 0).length + 8;
  const pictures = samples.reduce((sum, { data }) => sum + data.byteLength, 0);
  return new Blob(
    [
      new Uint8Array([
        ...kind,
        ...index(track, picturesAt),
        ...u32(pictures + 8),
        ...text("mdat"),
      ]),
      ...samples.map(({ data }) => data),
    ],
    { type: "video/mp4" }
  );
}
