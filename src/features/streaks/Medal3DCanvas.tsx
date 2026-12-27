import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { haptic } from "@/lib/haptic";
import { TIER_PALETTES } from "./tierPalettes";
import {
  drawMedalBackCanvas,
  drawMedalFrontCanvas,
  drawMedalRoughnessCanvas,
  type MedalFaceSpec,
} from "./medalTextures";

export interface Medal3DCanvasProps {
  spec: MedalFaceSpec;
  width: number;
  height: number;
  /** Surface context for the accessible Flip control contrast. */
  surface?: "surface" | "stage";
  /** Invoked when WebGL cannot initialise or loses context so the caller falls back cleanly. */
  onFallback: () => void;
}

/**
 * Create a pointy-top rounded hexagon Three.js Shape matching BadgeHex's
 * silhouette. Corner rounding lets bevelled edges catch continuous specular
 * highlights as the medal spins.
 */
function createRoundedHexShape(
  radius: number,
  cornerRadius: number
): THREE.Shape {
  const shape = new THREE.Shape();
  const vertices: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 6; i++) {
    // Pointy-top: +Y is up in Three.js, so start at +Math.PI/2 (12 o'clock)
    const angle = Math.PI / 2 - (i * Math.PI) / 3;
    vertices.push({
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
    });
  }

  for (let i = 0; i < 6; i++) {
    const prev = vertices[(i + 5) % 6];
    const curr = vertices[i];
    const next = vertices[(i + 1) % 6];

    const toPrevX = prev.x - curr.x;
    const toPrevY = prev.y - curr.y;
    const toPrevLen = Math.hypot(toPrevX, toPrevY) || 1;
    const p1x = curr.x + (toPrevX / toPrevLen) * cornerRadius;
    const p1y = curr.y + (toPrevY / toPrevLen) * cornerRadius;

    const toNextX = next.x - curr.x;
    const toNextY = next.y - curr.y;
    const toNextLen = Math.hypot(toNextX, toNextY) || 1;
    const p2x = curr.x + (toNextX / toNextLen) * cornerRadius;
    const p2y = curr.y + (toNextY / toNextLen) * cornerRadius;

    if (i === 0) shape.moveTo(p1x, p1y);
    else shape.lineTo(p1x, p1y);
    shape.quadraticCurveTo(curr.x, curr.y, p2x, p2y);
  }
  shape.closePath();
  return shape;
}

/** Map ShapeGeometry XY coordinates [-radius..radius] onto [0..1] square UVs. */
function normalizePlanarUVs(
  geometry: THREE.BufferGeometry,
  radius: number
): void {
  const pos = geometry.attributes.position;
  const uvs = new Float32Array(pos.count * 2);
  const span = radius * 2;
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = pos.getX(i) / span + 0.5;
    uvs[i * 2 + 1] = pos.getY(i) / span + 0.5;
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
}

/**
 * Pure procedural Three.js 3D metallic medal & badge canvas (zero external
 * models, zero cold-start weight). Supports 360° inertial drag-spin, phone
 * gyroscope reflection sweep, and 1-tap 180° flip to inspect the engraved
 * metallic back face.
 */
export default function Medal3DCanvas({
  spec,
  width,
  height,
  onFallback,
}: Medal3DCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [showingBack, setShowingBack] = useState(false);

  // Physics state kept in refs for allocation-free 60fps animation.
  const physicsRef = useRef({
    rotY: -0.58,
    rotX: 0.08,
    velY: 0.042,
    dragging: false,
    startX: 0,
    startY: 0,
    moved: false,
    lastX: 0,
    lastY: 0,
    lastMoveTime: 0,
    flipTargetY: null as number | null,
    gyroX: 0,
    gyroY: 0,
    showingBack: false,
  });

  // Stable key for rebuilding textures when spec fields change.
  const specKey = [
    spec.shape,
    spec.tier,
    spec.title,
    spec.subtitle ?? "",
    spec.earnedLabel ?? "",
    spec.figure ?? "",
    spec.unit ?? "",
    spec.edition ?? "",
    spec.accentColor ?? "",
    spec.imageSrc ?? "",
  ].join("|");

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
    } catch {
      onFallback();
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    const aspect = width / Math.max(1, height);
    const camera = new THREE.PerspectiveCamera(32, aspect, 0.1, 20);
    // Keep the medal generously framed across both square (badge) and 3:4 (medal) stages.
    camera.position.set(
      0,
      spec.shape === "round" ? 0.08 : 0,
      aspect < 0.9 ? 4.85 : 4.25
    );

    // Offline studio reflection environment — zero network requests.
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new RoomEnvironment();
    const envRT = pmrem.fromScene(envScene, 0.04);
    scene.environment = envRT.texture;
    envScene.dispose();

    // Studio three-point lighting (warm key + cool rim + soft fill).
    const ambient = new THREE.AmbientLight(0xffffff, 0.35);
    const keyLight = new THREE.DirectionalLight(0xfff6e9, 1.55);
    keyLight.position.set(2.4, 3.0, 3.6);
    const rimLight = new THREE.DirectionalLight(0xdce7ff, 0.95);
    rimLight.position.set(-2.6, -1.6, -2.8);
    scene.add(ambient, keyLight, rimLight);

    // Procedural front, engraved back, and brushed-metal roughness textures.
    const frontCanvas = document.createElement("canvas");
    frontCanvas.width = 512;
    frontCanvas.height = 512;
    const enamel = drawMedalFrontCanvas(frontCanvas, spec);

    const backCanvas = document.createElement("canvas");
    backCanvas.width = 512;
    backCanvas.height = 512;
    drawMedalBackCanvas(backCanvas, spec);

    const roughCanvas = document.createElement("canvas");
    roughCanvas.width = 256;
    roughCanvas.height = 256;
    drawMedalRoughnessCanvas(roughCanvas, spec.shape);

    const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    const frontTex = new THREE.CanvasTexture(frontCanvas);
    frontTex.colorSpace = THREE.SRGBColorSpace;
    frontTex.anisotropy = maxAniso;

    const backTex = new THREE.CanvasTexture(backCanvas);
    backTex.colorSpace = THREE.SRGBColorSpace;
    backTex.anisotropy = maxAniso;

    const roughTex = new THREE.CanvasTexture(roughCanvas);
    roughTex.anisotropy = maxAniso;

    const palette = TIER_PALETTES[spec.tier];
    const metalColor = new THREE.Color(palette.base);

    const rimMaterial = new THREE.MeshStandardMaterial({
      color: metalColor,
      metalness: 0.92,
      roughness: 0.22,
      envMapIntensity: 1.4,
    });

    const frontMaterial = new THREE.MeshStandardMaterial({
      map: frontTex,
      roughnessMap: roughTex,
      metalness: 0.72,
      roughness: 0.34,
      envMapIntensity: 1.15,
    });

    const backMaterial = new THREE.MeshStandardMaterial({
      map: backTex,
      roughnessMap: roughTex,
      metalness: 0.84,
      roughness: 0.3,
      envMapIntensity: 1.25,
    });

    const group = new THREE.Group();
    const geometries: THREE.BufferGeometry[] = [];

    if (spec.shape === "hex") {
      const hexShape = createRoundedHexShape(0.95, 0.11);
      const bodyGeo = new THREE.ExtrudeGeometry(hexShape, {
        depth: 0.15,
        bevelEnabled: true,
        bevelThickness: 0.06,
        bevelSize: 0.055,
        bevelSegments: 4,
        curveSegments: 8,
      });
      bodyGeo.translate(0, 0, -0.075);
      geometries.push(bodyGeo);
      group.add(new THREE.Mesh(bodyGeo, rimMaterial));

      const faceRadius = 0.91;
      const faceShape = createRoundedHexShape(faceRadius, 0.09);
      const frontGeo = new THREE.ShapeGeometry(faceShape, 8);
      normalizePlanarUVs(frontGeo, faceRadius);
      geometries.push(frontGeo);

      const frontPlate = new THREE.Mesh(frontGeo, frontMaterial);
      frontPlate.position.z = 0.138;
      group.add(frontPlate);

      const backPlate = new THREE.Mesh(frontGeo, backMaterial);
      backPlate.position.z = -0.138;
      backPlate.rotation.y = Math.PI;
      group.add(backPlate);
    } else {
      // Round challenge medal: milled coin body + chamfered bevel rings + top bail loop.
      const bodyGeo = new THREE.CylinderGeometry(1.0, 1.0, 0.16, 64, 1);
      bodyGeo.rotateX(Math.PI / 2);
      geometries.push(bodyGeo);
      group.add(new THREE.Mesh(bodyGeo, rimMaterial));

      const bevelGeo = new THREE.TorusGeometry(0.975, 0.048, 16, 64);
      geometries.push(bevelGeo);
      const frontBevel = new THREE.Mesh(bevelGeo, rimMaterial);
      frontBevel.position.z = 0.068;
      const backBevel = new THREE.Mesh(bevelGeo, rimMaterial);
      backBevel.position.z = -0.068;
      group.add(frontBevel, backBevel);

      const bailGeo = new THREE.TorusGeometry(0.15, 0.036, 12, 32);
      geometries.push(bailGeo);
      const bail = new THREE.Mesh(bailGeo, rimMaterial);
      bail.position.set(0, 1.09, 0);
      group.add(bail);

      const faceGeo = new THREE.CircleGeometry(0.94, 64);
      geometries.push(faceGeo);
      const frontPlate = new THREE.Mesh(faceGeo, frontMaterial);
      frontPlate.position.z = 0.094;
      group.add(frontPlate);

      const backPlate = new THREE.Mesh(faceGeo, backMaterial);
      backPlate.position.z = -0.094;
      backPlate.rotation.y = Math.PI;
      group.add(backPlate);
    }

    scene.add(group);

    let disposed = false;

    // Enamel has lower metalness than the polished blank. If a lazy
    // renderer or image fails, the initial drawing stays on the plate.
    function showEnamel() {
      if (disposed) return;
      frontTex.needsUpdate = true;
      frontMaterial.metalness = 0.36;
      frontMaterial.roughness = 0.28;
      frontMaterial.needsUpdate = true;
    }

    if (enamel) {
      void enamel.then(showEnamel, () => {});
    } else if (spec.imageSrc) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        if (disposed) return;
        drawMedalFrontCanvas(frontCanvas, spec, img);
        showEnamel();
      };
      img.src = spec.imageSrc;
    }

    // Optional passive phone-tilt light sweep (never prompts for permissions).
    const onOrientation = (event: DeviceOrientationEvent) => {
      if (typeof event.gamma !== "number" || typeof event.beta !== "number")
        return;
      const p = physicsRef.current;
      p.gyroX = Math.max(-1, Math.min(1, event.gamma / 45));
      p.gyroY = Math.max(-1, Math.min(1, (event.beta - 45) / 45));
    };
    if (typeof window.addEventListener === "function") {
      window.addEventListener("deviceorientation", onOrientation, {
        passive: true,
      });
    }

    const onContextLost = (event: Event) => {
      event.preventDefault();
      if (!disposed) onFallback();
    };
    canvas.addEventListener("webglcontextlost", onContextLost);

    let rafId = 0;
    let prevTime = performance.now();

    const tick = (now: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(tick);
      if (document.hidden) {
        prevTime = now;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;
      const dt60 = dt * 60;
      const p = physicsRef.current;

      if (p.flipTargetY !== null) {
        const diff = p.flipTargetY - p.rotY;
        if (Math.abs(diff) < 0.005) {
          p.rotY = p.flipTargetY;
          p.flipTargetY = null;
          p.velY = 0;
        } else {
          p.rotY += diff * Math.min(1, 0.16 * dt60);
        }
        p.rotX *= Math.pow(0.88, dt60);
      } else if (!p.dragging) {
        p.rotY += p.velY * dt60;
        p.velY *= Math.pow(0.94, dt60);
        if (Math.abs(p.velY) < 0.0004) p.velY = 0;
        p.rotX *= Math.pow(0.88, dt60);
      }

      // Gentle ambient gleam sway only once momentum settles, never fighting drags.
      const idleOffset =
        !p.dragging && p.flipTargetY === null && Math.abs(p.velY) < 0.002
          ? Math.sin(now * 0.0011) * 0.06
          : 0;

      group.rotation.y = p.rotY + idleOffset;
      group.rotation.x = p.rotX;

      // Subtle studio light shift from device tilt
      keyLight.position.x = 2.4 + p.gyroX * 1.8;
      keyLight.position.y = 3.0 - p.gyroY * 1.4;

      const isBack = Math.cos(p.rotY) < 0;
      if (isBack !== p.showingBack) {
        p.showingBack = isBack;
        setShowingBack(isBack);
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener("deviceorientation", onOrientation);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      geometries.forEach((g) => g.dispose());
      rimMaterial.dispose();
      frontMaterial.dispose();
      backMaterial.dispose();
      frontTex.dispose();
      backTex.dispose();
      roughTex.dispose();
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [specKey, width, height, onFallback]);

  const handleFlip = () => {
    haptic("select");
    const p = physicsRef.current;
    p.dragging = false;
    p.velY = 0;
    // Flip cleanly to the nearest opposite face (0 <-> PI mod 2PI).
    const halfTurns = Math.round(p.rotY / Math.PI);
    p.flipTargetY = (halfTurns + 1) * Math.PI;
  };

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const p = physicsRef.current;
    p.dragging = true;
    p.flipTargetY = null;
    p.velY = 0;
    p.startX = e.clientX;
    p.startY = e.clientY;
    p.moved = false;
    p.lastX = e.clientX;
    p.lastY = e.clientY;
    p.lastMoveTime = performance.now();
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = physicsRef.current;
    if (!p.dragging) return;
    if (
      !p.moved &&
      Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > 6
    ) {
      p.moved = true;
    }
    const dx = e.clientX - p.lastX;
    const dy = e.clientY - p.lastY;
    const now = performance.now();
    const dtMs = Math.max(8, now - p.lastMoveTime);

    const deltaY = dx * 0.013;
    p.rotY += deltaY;
    p.rotX = Math.max(-0.55, Math.min(0.55, p.rotX + dy * 0.009));
    // Smooth exponential blend of fling velocity (rad per 16.6ms frame)
    const instantVel = (deltaY / dtMs) * 16.67;
    p.velY = p.velY * 0.4 + Math.max(-0.32, Math.min(0.32, instantVel)) * 0.6;

    p.lastX = e.clientX;
    p.lastY = e.clientY;
    p.lastMoveTime = now;
  };

  const handlePointerUp = () => {
    const p = physicsRef.current;
    if (!p.dragging) return;
    p.dragging = false;
    if (!p.moved) {
      handleFlip();
      return;
    }
    // If the user paused their finger before lifting, zero out residual flick velocity.
    if (performance.now() - p.lastMoveTime > 90) {
      p.velY = 0;
    }
  };

  const handlePointerCancel = () => {
    const p = physicsRef.current;
    if (!p.dragging) return;
    p.dragging = false;
    p.velY = 0;
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLCanvasElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      handleFlip();
    }
  };

  return (
    <div
      data-testid="medal-3d-stage"
      data-showing-face={showingBack ? "back" : "front"}
      className="relative"
      style={{ width, height }}
    >
      <canvas
        ref={canvasRef}
        data-testid="medal-3d-canvas"
        role="button"
        tabIndex={0}
        width={width}
        height={height}
        aria-label={`${spec.title} 3D ${spec.tier} ${spec.shape === "hex" ? "badge" : "medal"}. ${
          showingBack
            ? "Showing engraved back. Tap to show front, or drag to spin."
            : "Drag to spin 360 degrees, or tap to flip to engraved back."
        }`}
        className="block rounded-2xl touch-none select-none cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        style={{ width, height }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onKeyDown={handleKeyDown}
      />
    </div>
  );
}
