import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { MedalFaceSpec } from "../medalTextures";

const supportsWebGLMock = vi.fn(() => false);
const preloadMedal3DMock = vi.fn();

vi.mock("../webglSupport", () => ({
  supportsWebGL: () => supportsWebGLMock(),
  preloadMedal3D: () => preloadMedal3DMock(),
}));

vi.mock("../Medal3DCanvas", () => ({
  default: ({
    spec,
    onFallback,
  }: {
    spec: MedalFaceSpec;
    onFallback: () => void;
  }) => (
    <div data-testid="mock-medal-3d">
      <span>{spec.title}</span>
      <button type="button" onClick={onFallback}>
        Trigger fallback
      </button>
    </div>
  ),
}));

import InteractiveMedalStage from "../InteractiveMedalStage";

const SPEC: MedalFaceSpec = {
  shape: "hex",
  tier: "gold",
  title: "30 days in a row",
  subtitle: "30-day streak",
  earnedLabel: "Earned 7 Dec 2026",
};

afterEach(() => {
  cleanup();
  supportsWebGLMock.mockReset();
  supportsWebGLMock.mockReturnValue(false);
  preloadMedal3DMock.mockReset();
});

describe("InteractiveMedalStage", () => {
  it("passes static children straight through when disabled (pre-reveal or Reduce Motion)", () => {
    supportsWebGLMock.mockReturnValue(true);
    render(
      <InteractiveMedalStage
        enabled={false}
        width={120}
        height={120}
        spec={SPEC}
      >
        <div data-testid="static-badge">Static Badge</div>
      </InteractiveMedalStage>
    );
    expect(screen.getByTestId("static-badge")).toBeInTheDocument();
    expect(screen.queryByTestId("tilt-medallion")).toBeNull();
    expect(screen.queryByTestId("mock-medal-3d")).toBeNull();
  });

  it("falls back to TiltMedallion when WebGL is unavailable", () => {
    supportsWebGLMock.mockReturnValue(false);
    render(
      <InteractiveMedalStage enabled width={120} height={120} spec={SPEC}>
        <div data-testid="static-badge">Static Badge</div>
      </InteractiveMedalStage>
    );
    expect(screen.getByTestId("tilt-medallion")).toBeInTheDocument();
    expect(screen.getByTestId("static-badge")).toBeInTheDocument();
    expect(screen.queryByTestId("mock-medal-3d")).toBeNull();
  });

  it("mounts lazy 3D Medal3DCanvas on WebGL devices and falls back cleanly if context fails", async () => {
    supportsWebGLMock.mockReturnValue(true);
    render(
      <InteractiveMedalStage
        enabled
        preload
        width={120}
        height={120}
        spec={SPEC}
      >
        <div data-testid="static-badge">Static Badge</div>
      </InteractiveMedalStage>
    );

    expect(preloadMedal3DMock).toHaveBeenCalledTimes(1);
    const stage3d = await screen.findByTestId("mock-medal-3d");
    expect(stage3d).toHaveTextContent("30 days in a row");

    fireEvent.click(screen.getByRole("button", { name: "Trigger fallback" }));
    expect(screen.getByTestId("tilt-medallion")).toBeInTheDocument();
    expect(screen.queryByTestId("mock-medal-3d")).toBeNull();
  });
});
