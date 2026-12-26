import type {
  ShareFormat,
  ShareBackground,
} from "@/components/share/ShareCardRenderer";
import { logger } from "@/lib/logger";
import { shareFile } from "@/lib/shareFile";
import { withAppLink } from "@/lib/publicLinks";

const FORMAT_DIMS: Record<ShareFormat, { w: number; h: number }> = {
  story: { w: 1080, h: 1920 },
  square: { w: 1080, h: 1080 },
};

/**
 * Each card stands far off the screen by its own `left` and `top`, and the
 * copy that is photographed keeps every computed style, so the copy stood
 * outside its own picture and the file came out empty. The browser writes
 * the offset into that copy twice, as `left`/`top` and as the logical
 * `inset-*`, and the later one wins: both have to go.
 */
const IN_FRAME = {
  position: "relative",
  left: "0",
  top: "0",
  insetInline: "0 auto",
  insetBlock: "0 auto",
};

/**
 * Rasterise a ShareCardRenderer node to a PNG File (SOCIAL S1).
 * Rendered at pixelRatio 2 for crispness; the node paints its own
 * background (brand gradient / dark / transparent), so we never pass a
 * fill — that keeps `transparent` genuinely transparent for the overlay
 * use case. Returns null on failure (caller surfaces a toast).
 */
export async function generateShareImage(
  node: HTMLElement,
  opts: { format: ShareFormat; background: ShareBackground }
): Promise<File | null> {
  try {
    const { toBlob } = await import("html-to-image");
    const { w, h } = FORMAT_DIMS[opts.format];
    const blob = await toBlob(node, {
      width: w,
      height: h,
      pixelRatio: 2,
      cacheBust: true,
      style: IN_FRAME,
      // No backgroundColor: the node's own inline background renders, and
      // omitting it preserves a transparent export for `transparent` mode.
    });
    if (!blob) return null;
    return new File([blob], `tropos-${opts.format}.png`, { type: "image/png" });
  } catch (e) {
    logger.error("Share image generation failed:", e);
    return null;
  }
}

/**
 * Hand a generated share card to the share sheet, its words ending in a
 * link to Tropos (`withAppLink`): `link`, the card's page (a public post's,
 * `publicPostUrl`, or its own, `sharedCardUrl`) or the sharer's invite
 * link, else the front door (Web Share API, which works in
 * browsers AND the iOS WKWebView), falling back to a download on the web
 * only: the native app has no download, so there a card the sheet cannot
 * take is a failure, not a silent "downloaded". A user-cancelled share
 * reports "cancelled", not a failure, so the caller doesn't show an error
 * toast. The mechanism is shareFile's (src/lib/shareFile.ts), which the
 * data exports share.
 *
 * The card is drawn after an await, so the tap that asked for it can have
 * expired by the time the sheet is asked for ("blocked"). Here that is a
 * failure: ShareCardSheet says "Couldn't share. Try again.", and tapping
 * Share again is the fresh tap the sheet needs.
 *
 * NATIVE SEAM: when @capacitor/share is added (needs `cap sync`), swap
 * the navigator.share branch in shareFile for the plugin on native.
 */
export async function shareImageFile(
  file: File,
  text: string,
  link?: string
): Promise<"shared" | "downloaded" | "cancelled" | "failed"> {
  // The link goes in the words, not as a separate url: several share
  // targets drop a url given beside a file, and keep the text.
  const outcome = await shareFile(file, { text: withAppLink(text, link) });
  return outcome === "blocked" ? "failed" : outcome;
}
