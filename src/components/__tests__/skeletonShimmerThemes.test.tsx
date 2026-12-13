import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Skeleton } from "../LoadingSkeleton";

/**
 * Regression guard: skeletons use only the calm opacity pulse
 * (`ds-skeleton-pulse`) and never sweep a glossy white sheen band across
 * pages on open. The former `.ds-skeleton::after` + `--skeleton-shimmer`
 * gradient band could also escape inline `SkeletonText`/`Held` spans and
 * sweep visibly across the whole viewport.
 */
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const indexCss = readFileSync(
  resolve(repoRoot, "src/index.css"),
  "utf8"
).replace(/\/\*[\s\S]*?\*\//g, "");
const animationsCss = readFileSync(
  resolve(repoRoot, "src/styles/animations.css"),
  "utf8"
).replace(/\/\*[\s\S]*?\*\//g, "");

describe("skeleton — calm pulse only, no sweeping sheen", () => {
  it("does not declare --skeleton-shimmer in index.css", () => {
    expect(indexCss).not.toContain("--skeleton-shimmer");
  });

  it("does not draw a .ds-skeleton::after sheen or ds-skeleton-sweep keyframe", () => {
    expect(animationsCss).not.toContain(".ds-skeleton::after");
    expect(animationsCss).not.toContain("ds-skeleton-sweep");
    expect(animationsCss).toContain("ds-skeleton-pulse");
  });

  it("renders Skeleton with no inline gradient background", () => {
    const { container } = render(<Skeleton />);
    const el = container.firstElementChild as HTMLElement;
    expect(el.style.backgroundImage).toBe("");
    expect(el).toHaveClass("ds-skeleton", "relative", "overflow-hidden");
  });
});
