import {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { TiltMedallion } from "./TiltMedallion";
import type { MedalFaceSpec } from "./medalTextures";
import { preloadMedal3D, supportsWebGL } from "./webglSupport";

const Medal3DCanvas = lazyRetry(() => import("./Medal3DCanvas"), {
  reloadOnChunkError: false,
});

interface BoundaryProps {
  fallback: ReactNode;
  children: ReactNode;
}

interface BoundaryState {
  failed: boolean;
}

class Medal3DErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  render() {
    if (this.state.failed) return this.props.fallback;
    return this.props.children;
  }
}

export interface InteractiveMedalStageProps {
  /** Active once the seal has broken and Reduce Motion is off. */
  enabled: boolean;
  /** Starts warming the lazy 3D chunk during seal taps before reveal. */
  preload?: boolean;
  width: number;
  height: number;
  spec: MedalFaceSpec;
  surface?: "surface" | "stage";
  /** Static badge/medal artwork shown pre-reveal, under Reduce Motion, and as TiltMedallion fallback. */
  children: ReactNode;
}

/**
 * Interactive 3D inspection stage for earned badges and challenge medals.
 *
 * - Pre-reveal or under Reduce Motion: renders the static badge/medal directly.
 * - On WebGL-capable devices once revealed: renders the lazy-loaded Three.js
 *   360° flippable bevelled metallic coin with engraved back face.
 * - While loading, or if WebGL / chunk loading fails: seamlessly falls back to
 *   `TiltMedallion` CSS 3D tilt with specular sheen.
 */
export default function InteractiveMedalStage({
  enabled,
  preload = false,
  width,
  height,
  spec,
  surface = "surface",
  children,
}: InteractiveMedalStageProps) {
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    if (preload) preloadMedal3D();
  }, [preload]);

  const handleFallback = useCallback(() => {
    setWebglFailed(true);
  }, []);

  if (!enabled) return <>{children}</>;

  const tiltFallback = <TiltMedallion enabled>{children}</TiltMedallion>;

  if (webglFailed || !supportsWebGL()) {
    return tiltFallback;
  }

  return (
    <Medal3DErrorBoundary fallback={tiltFallback}>
      <Suspense fallback={tiltFallback}>
        <Medal3DCanvas
          spec={spec}
          width={width}
          height={height}
          surface={surface}
          onFallback={handleFallback}
        />
      </Suspense>
    </Medal3DErrorBoundary>
  );
}
