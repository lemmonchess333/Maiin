import { useLayoutEffect } from "react";

/**
 * Says on <html> that a full-screen dark stage is up (`data-stage`), so the
 * phone's clock and battery turn light over it in the light theme too
 * (`systemChrome.ts`).
 */
export function useDarkStage(): void {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.stage = "";
    return () => {
      delete root.dataset.stage;
    };
  }, []);
}
