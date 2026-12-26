import { Suspense, type ComponentProps } from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { loadShareCardSheet } from "./loadShareCardSheet";

// Shared lazy boundary so Vite emits ShareCardSheet's preload dependency list
// once instead of duplicating it into every screen that offers card sharing.
const ShareCardSheet = lazyRetry(loadShareCardSheet, {
  reloadOnChunkError: false,
});

export default function ShareCardSheetLazy(
  props: ComponentProps<typeof ShareCardSheet>
) {
  return (
    <Suspense fallback={null}>
      <ShareCardSheet {...props} />
    </Suspense>
  );
}
