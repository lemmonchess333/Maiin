/**
 * Each kind of run is drawn by its own mark (ic-02), and a key nothing
 * draws falls back to a plain run rather than to a blank.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import RunTemplateIcon from "../RunTemplateIcon";
import { RUN_TEMPLATE_ICONS } from "../runTemplateIcons";

afterEach(cleanup);

/** Our marks carry their name as `data-icon`; lucide's as a class. */
function drawn(icon?: string | null) {
  const { container, unmount } = render(<RunTemplateIcon icon={icon} />);
  const svg = container.querySelector("svg");
  const name =
    svg?.getAttribute("data-icon") ??
    [...(svg?.classList ?? [])].find((c) => c.startsWith("lucide-"));
  unmount();
  return name;
}

describe("RunTemplateIcon", () => {
  it("draws one mark for each kind of run", () => {
    expect(drawn("person-standing")).toBe("RunIcon");
    expect(drawn("zap")).toBe("TempoIcon");
    expect(drawn("refresh-cw")).toBe("IntervalsIcon");
    expect(drawn("trending-up")).toBe("ProgressionIcon");
    expect(drawn("mountain")).toBe("HillsIcon");
    expect(drawn("route")).toBe("LongRunIcon");
    expect(drawn("flag")).toBe("RaceIcon");
    expect(drawn("timer")).toBe("lucide-timer");
  });

  it("knows every key a template stores", () => {
    const unknown = RUN_TEMPLATES.filter((t) => !RUN_TEMPLATE_ICONS[t.icon]);
    expect(unknown.map((t) => `${t.id}: ${t.icon}`)).toEqual([]);
  });

  it("falls back to a plain run for a missing or unknown key", () => {
    expect(drawn(undefined)).toBe("RunIcon");
    expect(drawn("no-such-icon")).toBe("RunIcon");
  });

  it("takes its size from the class it is given, and stays silent", () => {
    const { container } = render(
      <RunTemplateIcon icon="flag" className="size-6" />
    );
    const svg = container.querySelector("svg");
    expect(svg).toHaveClass("size-6");
    expect(svg).toHaveAttribute("aria-hidden", "true");
  });
});
