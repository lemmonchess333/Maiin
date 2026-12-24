/** The small drawings (`scripts/website/liftArt.ts`), by exercise id. */
const FILES = import.meta.glob<string>("./art/thumb-*.webp", {
  eager: true,
  query: "?no-inline",
  import: "default",
});

export const thumb = (id: string): string => FILES[`./art/thumb-${id}.webp`];
