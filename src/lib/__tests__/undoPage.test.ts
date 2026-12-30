/**
 * docs/ops/undo-a-release.md is read on the worst day, by someone in a
 * hurry, in the Firestore console. A switch it names that the code does not
 * read, or a type the code ignores, costs the hour the page is for: the
 * README said for months that `geminiEnabled` was in Remote Config, which
 * nothing reads. Every document, field, type and value in its switch table
 * is held to the code here, and every switch the code has is in the table.
 * Its first table, the part read first, is held to that one.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { upgradeRequired } from "@/lib/versionGate";
import { websiteRoute } from "@/website/sitePages";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (path: string) =>
  readFileSync(resolve(root, path), "utf8").replace(/\r\n/g, "\n");
const requireModule = createRequire(import.meta.url);

const page = read("docs/ops/undo-a-release.md");
const readme = read("README.md");
const serverIndex = read("functions/index.js");
const updateEmails = read("functions/updateEmails.js");

/** The switch table, one entry per row. */
const switches = page
  .split("\n")
  .filter((line) => /^\| `(?:config|system)\//.test(line))
  .map((line) => {
    const cells = line
      .split(" | ")
      .map((cell) => cell.replace(/^\| |\|$/g, ""));
    const code = (cell: string) => /`([^`]+)`/.exec(cell)?.[1] ?? "";
    return {
      document: code(cells[0]),
      field: code(cells[1]),
      type: cells[2].trim(),
      value: code(cells[3]),
      row: line,
    };
  });
const row = (field: string) => {
  const found = switches.find((entry) => entry.field === field);
  if (!found) throw new Error(`no switch row for ${field}`);
  return found;
};

/** The server's own files and the app's, tests left out. */
function sources(folder: string): string[] {
  return readdirSync(resolve(root, folder)).flatMap((name) => {
    if (name === "node_modules" || name.startsWith("__")) return [];
    const path = join(folder, name);
    if (statSync(resolve(root, path)).isDirectory()) return sources(path);
    return /\.(?:js|ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe("the switches the undo page names are the ones the code reads", () => {
  it("has the four switches, each in the document the code opens", () => {
    expect(
      switches.map(({ document, field, type }) => [document, field, type])
    ).toEqual([
      ["config/flags", "geminiEnabled", "boolean"],
      ["system/config", "deletionExecutorEnabled", "boolean"],
      ["system/config", "emailUpdatesPerDay", "number"],
      ["config/client", "minSupportedVersion", "string"],
    ]);
    expect(serverIndex).toContain('.doc("config/flags")');
    expect(read("functions/accountDeletion.js")).toContain(
      'firestore.doc("system/config")'
    );
    expect(updateEmails).toContain('.collection("system").doc("config")');
    expect(read("src/components/MinVersionGate.tsx")).toContain(
      'doc(db, "config", "client")'
    );
  });

  it("lists every flag the server asks about, so a new one cannot be left out", () => {
    const flags = new Set(
      sources("functions").flatMap((path) =>
        [...read(path).matchAll(/isFlagEnabled\("([^"]+)"\)/g)].map(
          (match) => match[1]
        )
      )
    );
    const listed = switches
      .filter((entry) => entry.document === "config/flags")
      .map((entry) => entry.field);
    expect([...flags].sort()).toEqual(listed.sort());
  });

  it("asks for a boolean where the text false would leave AI on", () => {
    // isFlagEnabled answers Boolean(value), and Boolean("false") is true.
    expect(serverIndex).toContain("return v === undefined ? true : Boolean(v)");
    expect(row("geminiEnabled")).toMatchObject({
      type: "boolean",
      value: "false",
    });
    expect(page).toMatch(/the text `"false"` leaves the first one on/);
    expect(readme).toMatch(/\*\*boolean\*\* field `geminiEnabled` = `false`/);
    expect(readme).not.toContain("Remote Config");
  });

  it("pauses deletions with the value it gives", () => {
    const { readsAsDisabled } = requireModule(
      "../../../functions/accountDeletion.js"
    ) as { readsAsDisabled: (value: unknown) => boolean };
    expect(row("deletionExecutorEnabled").value).toBe("false");
    expect(readsAsDisabled(false)).toBe(true);
    // Deleting the field turns it back on, as the page says.
    expect(readsAsDisabled(undefined)).toBe(false);
  });

  it("says the emails' real daily number, and stops them at zero", () => {
    const usual = /DEFAULT_DAILY_BUDGET = (\d+)/.exec(updateEmails)?.[1];
    expect(row("emailUpdatesPerDay").value).toBe("0");
    expect(row("emailUpdatesPerDay").row).toContain(`(normally ${usual})`);
    expect(updateEmails).toContain(
      "Number.isInteger(perDay) && perDay >= 0 ? perDay"
    );
  });

  it("locks out only older versions, never a value it cannot read", () => {
    const example = row("minSupportedVersion").value;
    const config = { minSupportedVersion: example };
    expect(upgradeRequired("1.3.0", config)).toBe(true);
    expect(upgradeRequired(example, config)).toBe(false);
    expect(upgradeRequired("1.3.0", { minSupportedVersion: "soon" })).toBe(
      false
    );
    expect(upgradeRequired("1.3.0", {})).toBe(false);
  });
});

describe("the first table, which is all some people will read", () => {
  /** Problem, what to do first, how long. */
  const first = page
    .split("\n## ")[0]
    .split("\n")
    .filter((line) => /^\| (?!What is wrong|-)/.test(line))
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim())
    );
  const doing = (problem: RegExp) => {
    const found = first.find(([what]) => problem.test(what));
    if (!found) throw new Error(`no row for ${problem}`);
    return found[1];
  };

  it("names only switches the table below has, with the same value", () => {
    const named = first.flatMap(([, action]) =>
      [...action.matchAll(/`([^`]+)`(?: (off)| to (\S+))?/g)].map(
        ([, field, off, to]) => ({ field, value: off ? "false" : to })
      )
    );
    expect(named.map(({ field }) => field)).toEqual([
      "geminiEnabled",
      "deletionExecutorEnabled",
      "emailUpdatesPerDay",
    ]);
    for (const { field, value } of named) {
      expect(value, field).toBe(row(field).value);
      // "Switch … off" is a boolean; the others are set to a value.
      if (value === "false") expect(row(field).type).toBe("boolean");
    }
  });

  it("sends its links to parts of the page that are there", () => {
    const anchors = new Set(
      [...page.matchAll(/^#+ (.+)$/gm)].map((match) =>
        match[1]
          .toLowerCase()
          .replace(/[^\w\s-]/g, "")
          .replace(/ /g, "-")
      )
    );
    const links = first.flatMap(([, action]) =>
      [...action.matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1])
    );
    expect(links.length).toBeGreaterThan(5);
    for (const link of links) {
      if (link.startsWith("#")) expect(anchors, link).toContain(link.slice(1));
      else if (!link.startsWith("https://"))
        expect(existsSync(resolve(root, "docs/ops", link)), link).toBe(true);
    }
  });

  it("gives the moderation page's whole address, where the page really is", () => {
    // troposfit.com is the website: that address there opens its Home.
    const { getStripeReturnBaseUrl } = requireModule(
      "../../../functions/helpers.js"
    ) as { getStripeReturnBaseUrl: () => string };
    const address = `${getStripeReturnBaseUrl()}admin/moderation`;
    expect(address).toMatch(/^https:\/\/[\w.]+github\.io\/Maiin\//);
    expect(read("src/App.tsx")).toContain('path="/admin/moderation"');
    expect(websiteRoute("/admin/moderation").kind).toBe("appAddress");
    expect(doing(/^One account/)).toContain(`(${address})`);
    expect(readme).toContain(`<${address}>`);
    expect(read("docs/ops/take-down-an-image.md")).toContain(`(${address})`);
  });

  it("says to copy the last hour first, before backups are mentioned", () => {
    expect(doing(/^Data is gone/)).toMatch(
      /^Under an hour ago: \[copy the last good minute\]\(#restore-the-database\) now/
    );
    const section = page
      .split("\n## Restore the database\n")[1]
      .split("\n## ")[0]
      .replace(/\s+/g, " ")
      .trim();
    expect(section).toMatch(
      /^\*\*If it happened less than an hour ago, make the copy now:\*\* the first command in step 2/
    );
    expect(section).toContain("it works even with backups off");
    // Step 2's first command is the one that needs no backup.
    expect(section.split("2. **Make the copy.**")[1]).toMatch(
      /^[^`]*```sh gcloud firestore databases clone /
    );
  });
});

describe("what the undo page points at exists", () => {
  it("names repository variables the release workflows read", () => {
    const workflows = readdirSync(resolve(root, ".github/workflows"))
      .map((name) => read(`.github/workflows/${name}`))
      .join("\n");
    const used = new Set(
      [...workflows.matchAll(/\bvars\.([A-Z_]+)/g)].map((match) => match[1])
    );
    for (const name of ["APP_RELEASED", "STORAGE_XSERVICE_APPROVED"]) {
      expect(page).toContain(`\`${name}\``);
      expect(used, name).toContain(name);
    }
  });

  it("says how to change a key, and names secrets the server has", () => {
    // The breach plan sends people here for it.
    expect(read("docs/legal/breach-plan.md").replace(/\s+/g, " ")).toContain(
      "change the key: `docs/ops/undo-a-release.md` says which"
    );
    const section = page
      .split("\n## Change a leaked key\n")[1]
      .split("\n## ")[0];
    const named = [...section.matchAll(/`([A-Z][A-Z_]+)`/g)].map(
      (match) => match[1]
    );
    expect(named.length).toBeGreaterThan(0);
    const bound = sources("functions").flatMap((path) =>
      [...read(path).matchAll(/defineSecret\(\s*"([A-Z_]+)"/g)].map(
        (match) => match[1]
      )
    );
    for (const name of named) expect(bound, name).toContain(name);
  });

  it.each([
    ["docs/ops/undo-a-release.md", page],
    ["docs/legal/breach-plan.md", read("docs/legal/breach-plan.md")],
  ])("%s links only to files that are there", (_name, text) => {
    const files = [...text.matchAll(/`((?:docs|scripts|functions)\/[^`\s]+)`/g)]
      .map((match) => match[1])
      .filter((path) => /\.\w+$/.test(path));
    expect(files.length).toBeGreaterThan(0);
    for (const path of files)
      expect(existsSync(resolve(root, path)), path).toBe(true);
  });

  it("is where the README and the failed-release issue send people", () => {
    expect(readme).toContain("(docs/ops/undo-a-release.md)");
    expect(readme).toContain("(docs/legal/breach-plan.md)");
    expect(read(".github/workflows/deploy-production.yml")).toContain(
      "docs/ops/undo-a-release.md"
    );
  });

  it("calls the failed-release issue by the title the release gives it", () => {
    const title = "Production release failing on main";
    expect(page).toContain(`"${title}"`);
    expect(read("docs/agents/ci-cd.md")).toContain(title);
    // The search has to find the issue the release itself opened, or every
    // failed release opens another.
    const release = read(".github/workflows/deploy-production.yml");
    expect(release).toContain(`--title "🚨 ${title}"`);
    expect(release).toContain(`--search "${title} in:title"`);
  });
});
