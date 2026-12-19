/**
 * The Pro offer's demo is checked against every screen it copies by hand
 * whenever one of them changes how it looks (`demoLooks.ts`).
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  DEMO_LOOKS_MANIFEST,
  DEPICTED,
  currentLooks,
  lookFingerprint,
} from "./demoLooks";

type Manifest = {
  screens: Record<string, { draws: string; look: string }>;
};

describe("the Pro offer's demo keeps up with the screens it draws", () => {
  it("was checked against each screen as it looks now", () => {
    const manifest = JSON.parse(
      readFileSync(resolve(process.cwd(), DEMO_LOOKS_MANIFEST), "utf8")
    ) as Manifest;
    const now = currentLooks();
    const moved = Object.keys(DEPICTED).filter(
      (path) => manifest.screens[path]?.look !== now[path]
    );
    expect(
      moved,
      moved.length === 0
        ? ""
        : `These screens look different from when the Pro offer's demo ` +
            `(src/components/paywall/ScanDemo.tsx) was last checked against ` +
            `them:\n${moved.map((p) => `  ${p}: ${DEPICTED[p]}`).join("\n")}\n` +
            `Look at /dev/ui's "Pro offer demo" beside each, change the demo ` +
            `where it no longer matches, then run: npm run pin:pro-demo`
    ).toEqual([]);
    expect(Object.keys(manifest.screens).sort()).toEqual(
      Object.keys(DEPICTED).sort()
    );
  });

  it("lists only screens that exist", () => {
    for (const path of Object.keys(DEPICTED)) {
      expect(existsSync(resolve(process.cwd(), path)), path).toBe(true);
    }
  });
});

describe("a screen's look", () => {
  const page = (body: string, logic = "") => `
    import { cn } from "@/lib/utils";
    export default function Page({ open }: { open: boolean }) {
      ${logic}
      return ${body};
    }`;

  it("moves with its classes, its words and its elements", () => {
    const base = lookFingerprint(
      "Page.tsx",
      page(`<div className="p-4"><span>Today</span></div>`)
    );
    expect(
      lookFingerprint(
        "Page.tsx",
        page(`<div className="p-5"><span>Today</span></div>`)
      )
    ).not.toBe(base);
    expect(
      lookFingerprint(
        "Page.tsx",
        page(`<div className="p-4"><span>Now</span></div>`)
      )
    ).not.toBe(base);
    expect(
      lookFingerprint(
        "Page.tsx",
        page(`<div className="p-4"><p>Today</p></div>`)
      )
    ).not.toBe(base);
    expect(
      lookFingerprint(
        "Page.tsx",
        page(
          `<div className={cn("p-4", open && "ring")}><span>Today</span></div>`
        )
      )
    ).not.toBe(base);
  });

  it("stays put when only the logic around it changes", () => {
    const base = lookFingerprint(
      "Page.tsx",
      page(`<div className="p-4"><span>Today</span></div>`, "const a = 1;")
    );
    expect(
      lookFingerprint(
        "Page.tsx",
        page(
          `<div className="p-4"><span>Today</span></div>`,
          "const a = 2; const label = 'unused';"
        )
      )
    ).toBe(base);
  });

  it("is a Swift file's whole text", () => {
    expect(lookFingerprint("Bar.swift", "let a = 1")).not.toBe(
      lookFingerprint("Bar.swift", "let a = 2")
    );
  });
});
