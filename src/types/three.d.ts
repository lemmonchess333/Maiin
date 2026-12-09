/**
 * Minimal ambient type declarations for the Three.js WebGL subset used by
 * `src/features/streaks/Medal3DCanvas.tsx`.
 *
 * Kept lightweight deliberately instead of installing `@types/three`, whose
 * transitive `@webgpu/types` + TSL node graph declarations push `tsc -b` past
 * Node's default 2 GB heap on the iOS simulator runner.
 */
declare module "three" {
  export const ACESFilmicToneMapping: number;
  export const SRGBColorSpace: string;

  export interface Vector3Like {
    x: number;
    y: number;
    z: number;
    set(x: number, y: number, z: number): void;
  }

  export interface EulerLike {
    x: number;
    y: number;
    z: number;
  }

  export class Object3D {
    position: Vector3Like;
    rotation: EulerLike;
    add(...objects: Object3D[]): this;
  }

  export class Group extends Object3D {
    constructor();
  }

  export class Scene extends Object3D {
    environment: Texture | null;
    constructor();
  }

  export class PerspectiveCamera extends Object3D {
    constructor(fov?: number, aspect?: number, near?: number, far?: number);
  }

  export class Color {
    constructor(color?: string | number);
  }

  export class AmbientLight extends Object3D {
    constructor(color?: Color | string | number, intensity?: number);
  }

  export class DirectionalLight extends Object3D {
    constructor(color?: Color | string | number, intensity?: number);
  }

  export class Texture {
    colorSpace: string;
    anisotropy: number;
    needsUpdate: boolean;
    dispose(): void;
  }

  export class CanvasTexture extends Texture {
    constructor(canvas: HTMLCanvasElement);
  }

  export class Material {
    needsUpdate: boolean;
    dispose(): void;
  }

  export interface MeshStandardMaterialParameters {
    color?: Color | string | number;
    map?: Texture | null;
    roughnessMap?: Texture | null;
    metalness?: number;
    roughness?: number;
    envMapIntensity?: number;
  }

  export class MeshStandardMaterial extends Material {
    metalness: number;
    roughness: number;
    constructor(parameters?: MeshStandardMaterialParameters);
  }

  export class Shape {
    constructor();
    moveTo(x: number, y: number): this;
    lineTo(x: number, y: number): this;
    quadraticCurveTo(aCPx: number, aCPy: number, aX: number, aY: number): this;
    closePath(): this;
  }

  export class BufferAttribute {
    readonly count: number;
    constructor(array: Float32Array, itemSize: number);
    getX(index: number): number;
    getY(index: number): number;
  }

  export class BufferGeometry {
    attributes: Record<string, BufferAttribute>;
    translate(x: number, y: number, z: number): this;
    rotateX(angle: number): this;
    setAttribute(name: string, attribute: BufferAttribute): this;
    dispose(): void;
  }

  export interface ExtrudeGeometryOptions {
    depth?: number;
    bevelEnabled?: boolean;
    bevelThickness?: number;
    bevelSize?: number;
    bevelSegments?: number;
    curveSegments?: number;
  }

  export class ExtrudeGeometry extends BufferGeometry {
    constructor(shape: Shape, options?: ExtrudeGeometryOptions);
  }

  export class ShapeGeometry extends BufferGeometry {
    constructor(shape: Shape, curveSegments?: number);
  }

  export class CylinderGeometry extends BufferGeometry {
    constructor(
      radiusTop?: number,
      radiusBottom?: number,
      height?: number,
      radialSegments?: number,
      heightSegments?: number
    );
  }

  export class TorusGeometry extends BufferGeometry {
    constructor(
      radius?: number,
      tube?: number,
      radialSegments?: number,
      tubularSegments?: number
    );
  }

  export class CircleGeometry extends BufferGeometry {
    constructor(radius?: number, segments?: number);
  }

  export class Mesh extends Object3D {
    constructor(geometry?: BufferGeometry, material?: Material);
  }

  export interface WebGLRenderTarget {
    texture: Texture;
    dispose(): void;
  }

  export class PMREMGenerator {
    constructor(renderer: WebGLRenderer);
    fromScene(scene: Scene, sigma?: number): WebGLRenderTarget;
    dispose(): void;
  }

  export interface WebGLRendererParameters {
    canvas?: HTMLCanvasElement;
    alpha?: boolean;
    antialias?: boolean;
    powerPreference?: WebGLPowerPreference;
  }

  export class WebGLRenderer {
    toneMapping: number;
    toneMappingExposure: number;
    outputColorSpace: string;
    readonly capabilities: {
      getMaxAnisotropy(): number;
    };
    constructor(parameters?: WebGLRendererParameters);
    setPixelRatio(value: number): void;
    setSize(width: number, height: number, updateStyle?: boolean): void;
    render(scene: Scene, camera: PerspectiveCamera): void;
    dispose(): void;
  }
}

declare module "three/examples/jsm/environments/RoomEnvironment.js" {
  import type { Scene } from "three";

  export class RoomEnvironment extends Scene {
    constructor();
    dispose(): void;
  }
}
