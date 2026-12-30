/**
 * What differs between the three builds one vite.config.ts makes: the
 * GitHub Pages preview, troposfit.com on Hosting and the iPhone app. The
 * config itself is loaded as each build loads it.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HtmlTagDescriptor, Plugin, UserConfig } from "vite";

const TARGETS = {
  preview: {},
  website: { HOSTING_TARGET: "firebase" },
  iphone: { CAPACITOR_BUILD: "true" },
} as const;

async function configFor(target: keyof typeof TARGETS): Promise<UserConfig> {
  vi.resetModules();
  vi.stubEnv("HOSTING_TARGET", "");
  vi.stubEnv("CAPACITOR_BUILD", "");
  for (const [name, value] of Object.entries(TARGETS[target]))
    vi.stubEnv(name, value);
  const { default: config } = await import("../vite.config");
  return (config as (env: { mode: string; command: string }) => UserConfig)({
    mode: "production",
    command: "build",
  });
}

/** The tags the build puts in its page to keep it out of search. */
function robotsTags(config: UserConfig): HtmlTagDescriptor[] {
  const plugin = (config.plugins ?? [])
    .flat()
    .find(
      (p): p is Plugin =>
        !!p && "name" in p && p.name === "tropos-preview-noindex"
    );
  const hook = plugin?.transformIndexHtml as
    (() => HtmlTagDescriptor[]) | undefined;
  return hook?.() ?? [];
}

/** The files a build's licence plugin writes. */
function licenceFiles(config: UserConfig): string[] {
  const plugin = (config.plugins ?? [])
    .flat()
    .find(
      (p): p is Plugin =>
        !!p && "name" in p && p.name === "tropos-open-source-licences"
    );
  const written: string[] = [];
  const hook = plugin?.generateBundle as unknown as (this: {
    emitFile: (file: { fileName: string }) => void;
  }) => void;
  hook.call({ emitFile: ({ fileName }) => written.push(fileName) });
  return written;
}

/** The groups of shared code the build makes, by their names. */
function codeGroups(config: UserConfig): string[] {
  const output = config.build?.rolldownOptions?.output as {
    codeSplitting: { groups: { debugName: string }[] };
  };
  return output.codeSplitting.groups.map((group) => group.debugName);
}

const APP_ONLY = [
  "cold-start core runtime",
  "leaf shared UI primitives",
  "leaf shared app helpers",
];

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("the three builds", () => {
  it("asks search engines to leave out the preview, and no other build", async () => {
    expect(robotsTags(await configFor("preview"))).toEqual([
      {
        tag: "meta",
        attrs: { name: "robots", content: "noindex" },
        injectTo: "head",
      },
    ]);
    expect(robotsTags(await configFor("website"))).toEqual([]);
    expect(robotsTags(await configFor("iphone"))).toEqual([]);
  });

  it("puts the open-source licences in the app, whose Settings shows them", async () => {
    for (const target of ["preview", "iphone"] as const)
      expect(licenceFiles(await configFor(target)), target).toEqual([
        "legal/open-source.txt",
      ]);
    expect(licenceFiles(await configFor("website"))).toEqual([]);
  });

  /* On the website these groups put the map library, 196 kB, in the first
     script of every page, Support's among them. */
  it("groups the app's shared code for the app, and not for the website", async () => {
    const website = codeGroups(await configFor("website"));
    for (const target of ["preview", "iphone"] as const)
      expect(codeGroups(await configFor(target)), target).toEqual(
        expect.arrayContaining(APP_ONLY)
      );
    expect(website.filter((name) => APP_ONLY.includes(name))).toEqual([]);
    expect(website).toEqual(["pinned packages", "lucide icons"]);
  });
});
