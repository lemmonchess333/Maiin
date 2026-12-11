import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const hapticMock = vi.fn();
vi.mock("@/lib/haptic", () => ({
  haptic: (...args: unknown[]) => hapticMock(...args),
}));

let rendererShouldThrow = false;
const disposeSpy = vi.fn();
const renderSpy = vi.fn();

vi.mock("three", () => {
  class Disposable {
    dispose = disposeSpy;
  }
  class Object3D {
    position = {
      x: 0,
      y: 0,
      z: 0,
      set(x: number, y: number, z: number) {
        this.x = x;
        this.y = y;
        this.z = z;
      },
    };
    rotation = { x: 0, y: 0, z: 0 };
    add() {
      return this;
    }
  }
  class BufferGeometry extends Disposable {
    attributes = {
      position: { count: 4, getX: () => 0, getY: () => 0 },
    };
    translate() {
      return this;
    }
    rotateX() {
      return this;
    }
    setAttribute() {
      return this;
    }
  }
  return {
    ACESFilmicToneMapping: 4,
    SRGBColorSpace: "srgb",
    WebGLRenderer: class {
      toneMapping = 0;
      toneMappingExposure = 1;
      outputColorSpace = "";
      capabilities = { getMaxAnisotropy: () => 4 };
      constructor() {
        if (rendererShouldThrow) throw new Error("WebGL unavailable");
      }
      setPixelRatio() {}
      setSize() {}
      render = renderSpy;
      dispose = disposeSpy;
    },
    Scene: class extends Object3D {
      environment: unknown = null;
    },
    PerspectiveCamera: class extends Object3D {},
    PMREMGenerator: class extends Disposable {
      fromScene() {
        return { texture: {}, dispose: disposeSpy };
      }
    },
    AmbientLight: class extends Object3D {},
    DirectionalLight: class extends Object3D {},
    CanvasTexture: class extends Disposable {
      colorSpace = "";
      anisotropy = 1;
      needsUpdate = false;
    },
    Color: class {},
    MeshStandardMaterial: class extends Disposable {
      metalness = 0.8;
      roughness = 0.25;
      needsUpdate = false;
    },
    Group: class extends Object3D {},
    Shape: class {
      moveTo() {}
      lineTo() {}
      quadraticCurveTo() {}
      closePath() {}
    },
    ExtrudeGeometry: class extends BufferGeometry {},
    ShapeGeometry: class extends BufferGeometry {},
    CylinderGeometry: class extends BufferGeometry {},
    TorusGeometry: class extends BufferGeometry {},
    CircleGeometry: class extends BufferGeometry {},
    BufferAttribute: class {},
    Mesh: class extends Object3D {},
  };
});

vi.mock("three/examples/jsm/environments/RoomEnvironment.js", () => ({
  RoomEnvironment: class {
    dispose = disposeSpy;
  },
}));

vi.mock("../medalTextures", () => ({
  drawMedalFrontCanvas: vi.fn(),
  drawMedalBackCanvas: vi.fn(),
  drawMedalRoughnessCanvas: vi.fn(),
}));

import Medal3DCanvas from "../Medal3DCanvas";

afterEach(() => {
  cleanup();
  rendererShouldThrow = false;
  hapticMock.mockClear();
  disposeSpy.mockClear();
  renderSpy.mockClear();
});

describe("Medal3DCanvas — Three.js 3D metallic badge & medal", () => {
  it("renders a 360-degree interactive canvas with tap and keyboard flip (no floating redo button) and disposes on unmount", () => {
    const onFallback = vi.fn();
    const { container, unmount } = render(
      <Medal3DCanvas
        spec={{
          shape: "hex",
          tier: "gold",
          title: "30 days in a row",
          subtitle: "30-day streak",
          earnedLabel: "Earned 7 Dec 2026",
        }}
        width={120}
        height={120}
        onFallback={onFallback}
      />
    );

    expect(onFallback).not.toHaveBeenCalled();
    expect(container.querySelectorAll("button")).toHaveLength(0);

    const canvas = screen.getByTestId("medal-3d-canvas");
    expect(canvas).toHaveAttribute(
      "aria-label",
      expect.stringContaining("30 days in a row")
    );

    // Drag across the canvas spins without triggering tap-to-flip
    fireEvent.pointerDown(canvas, { clientX: 60, clientY: 60, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 110, clientY: 50, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: 110, clientY: 50, pointerId: 1 });
    expect(hapticMock).not.toHaveBeenCalled();

    // Clean tap (< 6px travel) flips the medal with selection haptic
    fireEvent.pointerDown(canvas, { clientX: 60, clientY: 60, pointerId: 2 });
    fireEvent.pointerUp(canvas, { clientX: 62, clientY: 61, pointerId: 2 });
    expect(hapticMock).toHaveBeenCalledTimes(1);
    expect(hapticMock).toHaveBeenCalledWith("select");

    // Keyboard Enter / Space flips the medal for accessibility
    fireEvent.keyDown(canvas, { key: "Enter" });
    fireEvent.keyDown(canvas, { key: " " });
    expect(hapticMock).toHaveBeenCalledTimes(3);

    unmount();
    expect(disposeSpy).toHaveBeenCalled();
  });

  it("invokes onFallback cleanly when WebGLRenderer fails to initialize", () => {
    rendererShouldThrow = true;
    const onFallback = vi.fn();
    render(
      <Medal3DCanvas
        spec={{
          shape: "round",
          tier: "silver",
          title: "November Mileage",
          figure: "50",
          unit: "km",
          edition: "Nov 2026",
        }}
        width={184}
        height={245}
        surface="stage"
        onFallback={onFallback}
      />
    );
    expect(onFallback).toHaveBeenCalledTimes(1);
  });
});
