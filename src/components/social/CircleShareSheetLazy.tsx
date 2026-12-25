import { Suspense, type ComponentProps } from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { loadCircleShareSheet } from "./loadCircleShareSheet";

// Shared lazy boundary so Vite emits CircleShareSheet's preload dependency list
// once instead of duplicating it into every screen that offers circle sharing.
const CircleShareSheet = lazyRetry(loadCircleShareSheet, {
  reloadOnChunkError: false,
});

export default function CircleShareSheetLazy(
  props: ComponentProps<typeof CircleShareSheet>
) {
  return (
    <Suspense fallback={null}>
      <CircleShareSheet {...props} />
    </Suspense>
  );
}
