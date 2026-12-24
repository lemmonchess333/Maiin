import { useEffect, useState } from "react";

export type SheetLoad = "loading" | "ready" | "failed";

/** Whether a flipbook's picture is loaded and decoded, so its first frame
 *  never paints half drawn. `enabled` false never asks for it. */
export function useSheetLoad(url: string | null, enabled = true): SheetLoad {
  const [settled, setSettled] = useState<{ url: string; ok: boolean } | null>(
    null
  );
  useEffect(() => {
    if (!enabled || !url) return;
    let cancelled = false;
    const image = new Image();
    const loads = new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("sheet did not load"));
    });
    loads.catch(() => {});
    image.src = url;
    // `decode()` where the browser has it, so the first frame never paints
    // half-decoded; the load event where it does not (jsdom, an older
    // WebView).
    (typeof image.decode === "function" ? image.decode() : loads)
      .then(() => !cancelled && setSettled({ url, ok: true }))
      .catch(() => !cancelled && setSettled({ url, ok: false }));
    return () => {
      cancelled = true;
    };
  }, [url, enabled]);
  if (settled?.url !== url) return "loading";
  return settled?.ok ? "ready" : "failed";
}
