import plate240 from "@/website/art/plate-240.webp?no-inline";
import plate640 from "@/website/art/plate-640.webp?no-inline";
import plate900 from "@/assets/pro-demo/rigatoni.webp?no-inline";

/**
 * The owner's own photograph of a meal (`src/assets/pro-demo/README.md`),
 * the one the app's Pro offer reads, at the size the page draws it. The
 * page around it crops it.
 */
export default function PlatePhoto({
  alt,
  sizes,
  priority = false,
  className,
}: {
  alt: string;
  /** How wide the picture is drawn, for the browser's choice of file. */
  sizes: string;
  /** In the first screen: fetched at once. */
  priority?: boolean;
  className?: string;
}) {
  return (
    <img
      src={plate640}
      srcSet={`${plate240} 240w, ${plate640} 640w, ${plate900} 900w`}
      sizes={sizes}
      alt={alt}
      width={900}
      height={1200}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : undefined}
      decoding="async"
      className={className}
    />
  );
}
