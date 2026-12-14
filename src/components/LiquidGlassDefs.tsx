import { useEffect, useState } from "react";
import {
  buildGlassRefractionMap,
  supportsBackdropSvgFilter,
  type GlassRefractionMap,
} from "@/lib/liquidGlass";

export const GLASS_CAPSULE_FILTER_ID = "tropos-glass-capsule";
export const GLASS_LENS_FILTER_ID = "tropos-glass-lens";

interface LiquidGlassDefsProps {
  /** Ref to the floating capsule element so refraction maps track its exact size. */
  capsuleRef: React.RefObject<HTMLDivElement | null>;
  /** Number of equal tab slots inside the capsule (determines droplet lens width). */
  tabCount: number;
  /** Disable SVG refraction on desktop left rail or when reduced transparency is on. */
  enabled: boolean;
  /** Called once the SVG displacement filters are ready in the DOM. */
  onReady?: () => void;
}

/**
 * Renders hidden SVG `<filter>` definitions carrying Snell's-law convex-squircle
 * displacement maps + subtle micro-prism chromatic dispersion (R/G/B dispersion
 * only along the curved glass bezel; flat core stays 100% neutral).
 *
 * Lazy-loaded ONLY on Chromium engines where `backdrop-filter: url(#id)` is
 * supported (`supportsBackdropSvgFilter()`), shipping zero bytes to iOS/Safari.
 */
export default function LiquidGlassDefs({
  capsuleRef,
  tabCount,
  enabled,
  onReady,
}: LiquidGlassDefsProps) {
  const [maps, setMaps] = useState<{
    capsule: GlassRefractionMap;
    lens: GlassRefractionMap;
  } | null>(null);

  useEffect(() => {
    if (!enabled || !supportsBackdropSvgFilter()) return;
    const el = capsuleRef.current;
    if (!el) return;

    const rebuild = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 24) return;
      const capsule = buildGlassRefractionMap({
        width: rect.width,
        height: rect.height,
        bezelPx: 16,
        ior: 1.5,
        thickness: 18,
        lensZoom: 0,
      });
      const lensW = Math.max(44, (rect.width - 10) / Math.max(1, tabCount));
      const lensH = Math.max(36, rect.height - 10);
      const lens = buildGlassRefractionMap({
        width: lensW,
        height: lensH,
        bezelPx: 15,
        ior: 1.54,
        thickness: 22,
        lensZoom: 0.085,
      });
      if (capsule && lens) {
        setMaps({ capsule, lens });
        onReady?.();
      }
    };

    const rafId = window.requestAnimationFrame(rebuild);
    if (typeof ResizeObserver === "undefined") {
      return () => window.cancelAnimationFrame(rafId);
    }
    const ro = new ResizeObserver(rebuild);
    ro.observe(el);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [capsuleRef, tabCount, enabled, onReady]);

  if (!enabled || !maps) return null;

  const { capsule, lens } = maps;

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="0"
      height="0"
      className="pointer-events-none absolute overflow-hidden"
      style={{ position: "absolute", width: 0, height: 0 }}
    >
      <defs>
        {/* Outer capsule: convex-squircle edge refraction + micro-prism dispersion */}
        <filter
          id={GLASS_CAPSULE_FILTER_ID}
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={capsule.dataUrl}
            x="0"
            y="0"
            width={capsule.width}
            height={capsule.height}
            preserveAspectRatio="none"
            result="disp"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="disp"
            scale={capsule.scale * 0.92}
            xChannelSelector="R"
            yChannelSelector="G"
            result="rDisp"
          />
          <feColorMatrix
            in="rDisp"
            type="matrix"
            values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
            result="rOnly"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="disp"
            scale={capsule.scale}
            xChannelSelector="R"
            yChannelSelector="G"
            result="gDisp"
          />
          <feColorMatrix
            in="gDisp"
            type="matrix"
            values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 0 0"
            result="gOnly"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="disp"
            scale={capsule.scale * 1.09}
            xChannelSelector="R"
            yChannelSelector="G"
            result="bDisp"
          />
          <feColorMatrix
            in="bDisp"
            type="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 0 0"
            result="bOnly"
          />
          <feComposite
            in="rOnly"
            in2="gOnly"
            operator="arithmetic"
            k1="0"
            k2="1"
            k3="1"
            k4="0"
            result="rg"
          />
          <feComposite
            in="rg"
            in2="bOnly"
            operator="arithmetic"
            k1="0"
            k2="1"
            k3="1"
            k4="0"
          />
        </filter>

        {/* Active droplet lens: stronger convex dome magnification + rim prism */}
        <filter
          id={GLASS_LENS_FILTER_ID}
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={lens.dataUrl}
            x="0"
            y="0"
            width={lens.width}
            height={lens.height}
            preserveAspectRatio="none"
            result="disp"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="disp"
            scale={lens.scale * 0.9}
            xChannelSelector="R"
            yChannelSelector="G"
            result="rDisp"
          />
          <feColorMatrix
            in="rDisp"
            type="matrix"
            values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
            result="rOnly"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="disp"
            scale={lens.scale}
            xChannelSelector="R"
            yChannelSelector="G"
            result="gDisp"
          />
          <feColorMatrix
            in="gDisp"
            type="matrix"
            values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 0 0"
            result="gOnly"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="disp"
            scale={lens.scale * 1.12}
            xChannelSelector="R"
            yChannelSelector="G"
            result="bDisp"
          />
          <feColorMatrix
            in="bDisp"
            type="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 0 0"
            result="bOnly"
          />
          <feComposite
            in="rOnly"
            in2="gOnly"
            operator="arithmetic"
            k1="0"
            k2="1"
            k3="1"
            k4="0"
            result="rg"
          />
          <feComposite
            in="rg"
            in2="bOnly"
            operator="arithmetic"
            k1="0"
            k2="1"
            k3="1"
            k4="0"
          />
        </filter>
      </defs>
    </svg>
  );
}
