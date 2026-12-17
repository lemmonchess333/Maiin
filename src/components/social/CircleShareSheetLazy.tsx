import { Suspense, type ComponentProps } from "react";
import { lazyRetry } from "@/lib/lazyRetry";

// Shared lazy boundary so Vite emits CircleShareSheet's preload dependency list
// once instead of duplicating it into every screen that offers circle sharing.
const CircleShareSheet = lazyRetry(() => import("./CircleShareSheet"), {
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
