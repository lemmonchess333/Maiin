let cachedWebGLSupport: boolean | null = null;

/**
 * Synchronously detect whether the current runtime can create a WebGL context.
 * Checks `WebGLRenderingContext` first so headless/JSDOM test runs return false
 * cleanly without touching `canvas.getContext`.
 */
export function supportsWebGL(): boolean {
  if (cachedWebGLSupport !== null) return cachedWebGLSupport;
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    typeof WebGLRenderingContext === "undefined"
  ) {
    cachedWebGLSupport = false;
    return false;
  }
  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl2") ??
      canvas.getContext("webgl") ??
      canvas.getContext("experimental-webgl");
    cachedWebGLSupport = Boolean(gl);
    if (gl && "getExtension" in gl) {
      const lose = (gl as WebGLRenderingContext).getExtension(
        "WEBGL_lose_context"
      );
      lose?.loseContext();
    }
  } catch {
    cachedWebGLSupport = false;
  }
  return cachedWebGLSupport;
}

/** Warm the lazy Three.js medal chunk during the seal-break taps so the 3D coin is ready on shatter. */
export function preloadMedal3D(): void {
  if (!supportsWebGL()) return;
  void import("./Medal3DCanvas").catch(() => {
    // Offline/chunk failure is handled cleanly by InteractiveMedalStage's ErrorBoundary fallback.
  });
}

/** Test-only reset for cached WebGL capability detection. */
export function resetWebGLSupportCache(): void {
  cachedWebGLSupport = null;
}
