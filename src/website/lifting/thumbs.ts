/** The drawings in lists and on the logging stage
 *  (`scripts/website/liftArt.ts`), by exercise id. */
const FILES = import.meta.glob<string>("./art/{thumb,lift}-*.webp", {
  eager: true,
  query: "?no-inline",
  import: "default",
});

export const thumb = (id: string): string => FILES[`./art/thumb-${id}.webp`];
export const drawing = (id: string): string => FILES[`./art/lift-${id}.webp`];
