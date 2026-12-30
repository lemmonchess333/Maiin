/**
 * The licences of the open-source software Tropos ships, as one text file
 * the build writes (`legal/open-source.txt`) and Settings > Support & legal
 * > Credits and licences shows. MIT, BSD, ISC and Apache each ask for their
 * notice to travel with a copy, and a minified bundle drops most of them.
 *
 * It is read from the packages installed, never kept in the repo: a
 * committed copy would be out of date after every dependency update.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Plugin } from "vite";

/** Where the file is served from, under the build's base. */
export const OPEN_SOURCE_FILE = "legal/open-source.txt";

/** The Swift packages the iPhone app adds to the npm ones. They are fetched
 *  when Xcode builds, so their notices are written here. */
export const SWIFT_PACKAGES: readonly SwiftPackage[] = [
  ["firebase-ios-sdk", "Apache-2.0", "Google"],
  ["GoogleSignIn-iOS", "Apache-2.0", "Google"],
  ["GoogleUtilities", "Apache-2.0", "Google"],
  ["GoogleDataTransport", "Apache-2.0", "Google"],
  ["gtm-session-fetcher", "Apache-2.0", "Google"],
  ["GTMAppAuth", "Apache-2.0", "Google"],
  ["promises", "Apache-2.0", "Google"],
  ["app-check", "Apache-2.0", "Google"],
  ["AppAuth-iOS", "Apache-2.0", "The AppAuth for iOS Authors"],
  ["cordova-ios", "Apache-2.0", "The Apache Software Foundation"],
  ["purchases-ios", "MIT", "Copyright (c) 2024 RevenueCat, Inc."],
  ["purchases-hybrid-common", "MIT", "Copyright (c) 2019 RevenueCat, Inc."],
  ["ion-ios-filesystem", "MIT", "Copyright (c) 2025 Ionic"],
].map(([name, licence, notice]) => ({ name, licence, notice }));

interface SwiftPackage {
  name: string;
  licence: string;
  notice: string;
}

/** Build tools whose own code ends up in what ships. */
const ALSO_SHIPPED = ["tailwindcss"];

interface Installed {
  name: string;
  licence: string;
  /** Its copyright lines, or who made it where it ships none. */
  notices: string[];
  /** Its licence with those lines taken off the top, or "". */
  text: string;
}

const COPYRIGHT = /^\W*(?:portions )?copyright\b/i;
const TITLE = /^\W*(?:the )?[\w .-]{0,40}licen[cs]e\W*(?:\(\w+\))?\W*$/i;
const LICENCE_FILE = /^(?:licen[cs]e|copying|notice)/i;

interface PackageJson {
  name: string;
  license?: string;
  author?: string | { name?: string };
  repository?: string | { url?: string };
  dependencies?: Record<string, string>;
}

const packageJson = (dir: string) =>
  JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as PackageJson;

/** The folder `name` resolves to from `from`, as Node looks for it. */
function folderOf(name: string, from: string): string | null {
  for (let dir = from; ; dir = dirname(dir)) {
    const found = join(dir, "node_modules", name);
    if (existsSync(join(found, "package.json"))) return found;
    if (dirname(dir) === dir) return null;
  }
}

function read(dir: string): Installed {
  const pkg = packageJson(dir);
  const files = readdirSync(dir)
    .filter((f) => LICENCE_FILE.test(f) && statSync(join(dir, f)).isFile())
    .sort();
  const lines = files
    .map((f) => readFileSync(join(dir, f), "utf8").trim())
    .join("\n\n")
    .split(/\r?\n/);
  const notices: string[] = [];
  let start = 0;
  for (; start < lines.length; start++) {
    const line = lines[start].trim();
    if (COPYRIGHT.test(line)) notices.push(line);
    else if (line && !TITLE.test(line)) break;
  }
  const author = typeof pkg.author === "string" ? pkg.author : pkg.author?.name;
  if (notices.length === 0 && author)
    notices.push(author.replace(/\s*[<(].*$/, ""));
  // The Mozilla licence also asks where its source can be had.
  if (pkg.license?.startsWith("MPL")) {
    const from =
      typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
    notices.push(`Source: ${from?.replace(/^git\+|\.git$/g, "")}`);
  }
  return {
    name: pkg.name,
    licence: pkg.license ?? "",
    notices,
    text: lines.slice(start).join("\n").trim(),
  };
}

/** Every package `root` ships: its dependencies and theirs. */
export function shippedPackages(root: string): Installed[] {
  const seen = new Map<string, Installed>();
  const walk = (name: string, from: string) => {
    const dir = folderOf(name, from);
    if (!dir || seen.has(dir)) return;
    const installed = read(dir);
    seen.set(dir, installed);
    for (const next of Object.keys(packageJson(dir).dependencies ?? {}))
      walk(next, dir);
  };
  for (const name of [
    ...Object.keys(packageJson(root).dependencies ?? {}),
    ...ALSO_SHIPPED,
  ])
    walk(name, root);
  return [...seen.values()];
}

const sameText = (text: string) => text.toLowerCase().replace(/\W+/g, " ");

/** Lines broken at 80 columns run on, so a phone breaks them where it
 *  needs to. A list's item keeps its own line. */
const unwrapped = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((paragraph) =>
      paragraph
        .split("\n")
        .map((line) => line.trim())
        .reduce((out, line) =>
          /^(?:[*•-]|\(?\w{1,2}[.)])\s/.test(line)
            ? `${out}\n${line}`
            : `${out} ${line}`
        )
    )
    .join("\n\n");

/** One licence, and the packages that come under it. */
export interface LicenceGroup {
  licence: string;
  packages: { name: string; notices: string[] }[];
  text: string;
}

/** The licences a package comes under: both of "MIT AND ISC", and the first
 *  of a choice. */
const licencesOf = (licence: string) =>
  licence.replace(/[()]/g, "").split(" OR ")[0].split(" AND ");

/** Packages that carry the same words share one copy of them. One that
 *  ships none goes with the first of its licence. */
export function licenceGroups(root: string): LicenceGroup[] {
  const packages = shippedPackages(root);
  const groups = new Map<string, LicenceGroup>();
  const add = (group: LicenceGroup, name: string, notices: string[]) => {
    if (!group.packages.some((p) => p.name === name))
      group.packages.push({ name, notices });
  };
  for (const { name, licence, notices, text } of packages) {
    if (!text) continue;
    const key = sameText(text);
    const group = groups.get(key) ?? { licence, packages: [], text };
    groups.set(key, group);
    add(group, name, notices);
  }
  const ordered = [...groups.values()].sort(
    (a, b) => b.packages.length - a.packages.length
  );
  for (const { name, licence, notices } of [
    ...packages
      .filter((p) => !p.text)
      .map((p) => ({ name: p.name, licence: p.licence, notices: p.notices })),
    ...SWIFT_PACKAGES.map((p) => ({ ...p, notices: [p.notice] })),
  ]) {
    for (const one of licencesOf(licence)) {
      let group = ordered.find((g) => g.licence === one);
      if (!group) {
        group = { licence: one, packages: [], text: "" };
        ordered.push(group);
      }
      add(group, name, notices);
    }
  }
  for (const group of ordered)
    group.packages.sort((a, b) => a.name.localeCompare(b.name, "en"));
  return ordered;
}

export function openSourceLicences(root: string): string {
  return licenceGroups(root)
    .map(({ licence, packages, text }) =>
      [
        licence,
        packages
          .map(({ name, notices }) => [name, ...notices].join("\n"))
          .join("\n\n"),
        unwrapped(text),
      ].join("\n\n")
    )
    .join("\n\n\n")
    .concat("\n");
}

/** Writes the file into the build, and serves it in development. The website
 *  has no page that shows it. */
export function openSourceLicencesPlugin(
  root: string,
  enabled: boolean
): Plugin {
  return {
    name: "tropos-open-source-licences",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.split("?")[0].endsWith(`/${OPEN_SOURCE_FILE}`))
          return next();
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.end(openSourceLicences(root));
      });
    },
    generateBundle() {
      if (!enabled) return;
      this.emitFile({
        type: "asset",
        fileName: OPEN_SOURCE_FILE,
        source: openSourceLicences(root),
      });
    },
  };
}
