/**
 * A full-screen layer clears the status bar, as pages do.
 *
 * Pages sit inside Layout, which pads its main column by `--safe-top` (the
 * iPhone's status bar, `env(safe-area-inset-top)` with index.css's iOS
 * fallback). A `fixed inset-0` layer is laid out against the viewport, not
 * that column, so it gets none of it: the workout session, its finish
 * screen, Social's people search and the food camera each put their title
 * or close button where the clock and battery are, found on the App Store
 * screenshot capture's iPhone safe areas. Each now pads by the same
 * `--safe-top`, on the layer or on the bar at its top.
 *
 * The same holds for a route App.tsx renders outside Layout: the run
 * screens, the legal pages Settings links to, the weekly recap and the
 * operator pages. Each pads its own top, and the second test keeps the list
 * of such routes complete, so a new one cannot miss it.
 *
 * The iPhone Duo keeps its status bar in a column at the side, on its outer
 * display and on the inner one open on its side (DESIGN_DECISIONS §14aa), so the
 * same layers also pad by `--safe-left` and `--safe-right` (0 on every
 * portrait iPhone), as Layout's shell, the tab bar and the live run do.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const src = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel: string) => readFileSync(join(src, rel), "utf8");

function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return entry.name === "__tests__" ? [] : tsxFiles(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}

const CLEARS_STATUS_BAR = /--safe-top|safe-area-pt|safe-area-inset-top/;

/** Each route App.tsx renders outside Layout, and the file that pads it. */
const OUTSIDE_LAYOUT: Record<string, string> = {
  // The three legal pages stand in one shell, whose bar pads itself.
  "/privacy": "components/legal/LegalPage.tsx",
  "/terms": "components/legal/LegalPage.tsx",
  "/support": "components/legal/LegalPage.tsx",
  // Signed out, a shared post's public page; signed in, the same path is
  // ActivityPost inside Layout.
  "/activity/:activityId": "pages/PublicPost.tsx",
  "/review": "components/review/RecapStory.tsx",
  "/run": "pages/Run.tsx",
  "/run-summary": "pages/RunSummary.tsx",
  // Circuit mode (Circ1): its picker, runner and finish each pad themselves.
  "/circuit": "components/circuit/CircuitRunner.tsx",
  "/diagnostics": "pages/Diagnostics.tsx",
  "/admin/moderation": "pages/AdminModeration.tsx",
  // Setup before there is an account (A6), and the trial offer that ends
  // it: each pads itself.
  "/setup": "pages/Onboarding.tsx",
  "/trial-offer": "pages/TrialOffer.tsx",
  // During setup, the account page renders in App.tsx's own padded <main>.
  "/settings/account": "App.tsx",
};

/** The same pages, where the frame that pads one is not the page itself,
 *  or it has more than one screen; and the screens the gates put up. */
const PAGES_OUTSIDE_LAYOUT = [
  ...Object.values(OUTSIDE_LAYOUT).filter(
    (file) =>
      file !== "components/review/RecapStory.tsx" &&
      file !== "pages/PublicPost.tsx"
  ),
  "pages/WeeklyReview.tsx",
  "components/share/SharedLanding.tsx",
  "components/circuit/CircuitPicker.tsx",
  "components/circuit/CircuitFinish.tsx",
  "pages/Login.tsx",
  "components/MinVersionGate.tsx",
  "components/ProfileUnavailable.tsx",
  "components/healthConsent/HealthConsentGate.tsx",
  "components/healthConsent/HealthConsentRoutes.tsx",
];

/**
 * Where the `<Route>` opened at `start` closes: its `</Route>`, past the
 * routes nested in it (Train's session pages sit inside `/program`).
 */
function closingRoute(app: string, start: number): number {
  let depth = 0;
  const tags = /<Route\b|<\/Route>/g;
  tags.lastIndex = start;
  for (let m = tags.exec(app); m; m = tags.exec(app)) {
    if (m[0] === "</Route>") {
      depth--;
      if (depth === 0) return m.index;
      continue;
    }
    // The opening tag ends at the first `>` outside its props' braces; a
    // `/>` there closes it at once.
    let braces = 0;
    let i = m.index + m[0].length;
    for (; i < app.length; i++) {
      if (app[i] === "{") braces++;
      else if (app[i] === "}") braces--;
      else if (app[i] === ">" && braces === 0) break;
    }
    if (app[i - 1] !== "/") depth++;
    tags.lastIndex = i;
  }
  throw new Error("a <Route> that never closes");
}

describe("full-screen layers clear the status bar", () => {
  it("pads every opaque full-screen layer by the safe area, on the layer or its top bar", () => {
    const layers: { where: string; clears: boolean; sides: boolean }[] = [];
    for (const file of tsxFiles(src)) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(
        /className="([^"]*\bfixed inset-0\b[^"]*)"/g
      )) {
        const cls = m[1];
        const opaque = /(^|\s)bg-(background|black)(\s|$)/.test(cls);
        // The dark stage of a full-screen reward (a medal, a league
        // result, an anniversary) or the flyover: held to the side column
        // below; each clears the status bar on the column inside it.
        const stage = /(^|\s)bg-stage(\s|$)/.test(cls);
        const centred =
          /\bitems-center\b/.test(cls) && /\bjustify-center\b/.test(cls);
        if (!(opaque || stage) || centred) continue;
        // The layer's own tag, its style and its first row of content.
        const start = m.index ?? 0;
        const window = text.slice(Math.max(0, start - 200), start + 900);
        const line = text.slice(0, start).split("\n").length;
        // The signed-out screens' own page, laid over the form (Forgot
        // password): the shell pads every side, as the next check holds.
        const authShell = /"ds-auth-shell\b/.test(window);
        layers.push({
          where: `${relative(src, file)}:${line}`,
          clears: !opaque || authShell || CLEARS_STATUS_BAR.test(window),
          sides:
            authShell || (/--safe-left/.test(cls) && /--safe-right/.test(cls)),
        });
      }
    }
    const shell = read("styles/components.css").match(
      /\n\.ds-auth-shell \{([^}]*)\}/
    )![1];
    for (const side of ["top", "right", "bottom", "left"])
      expect(shell).toContain(`var(--safe-${side})`);
    // Anchor: a scan that found nothing would pass whatever the layers did.
    expect(layers.length).toBeGreaterThanOrEqual(6);
    expect(layers.filter((l) => !l.clears).map((l) => l.where)).toEqual([]);
    // And the side column, on the layer itself.
    expect(layers.filter((l) => !l.sides).map((l) => l.where)).toEqual([]);
  });

  it("keeps the shell, the tab bar and the live run clear of the side column", () => {
    const sides =
      /--safe-left[\s\S]*--safe-right|--safe-right[\s\S]*--safe-left/;
    const layout = read("components/Layout.tsx");
    expect(layout).toContain("pl-[var(--safe-left)] pr-[var(--safe-right)]");
    const frame = read("styles/components.css");
    const nav = frame.slice(frame.indexOf(".bottom-nav-frame {"));
    expect(nav.slice(0, nav.indexOf("}"))).toMatch(sides);
    const run = read("pages/Run.tsx");
    expect(run).toMatch(
      /className=\{`fixed inset-0 z-50 flex flex-col pt-\[var\(--safe-top\)\] pl-\[var\(--safe-left\)\] pr-\[var\(--safe-right\)\]/
    );
    // On the full-bleed map: the GPS chip and the banners (one stack), the
    // zoom stack and the credit start inside the column.
    expect(run).toContain(
      "absolute left-[var(--safe-left)] right-[var(--safe-right)] top-[calc(var(--safe-top)+0.75rem)] z-30"
    );
    expect(run).toContain('"--map-overlay-right": "var(--safe-right)"');
    expect(read("components/run/RunMap.tsx")).toContain(
      "right-[calc(var(--map-overlay-right,0px)+0.75rem)]"
    );
    expect(read("lib/basemapCredit.css")).toContain(
      "var(--map-overlay-right, 0px)"
    );
    // The run's panel: its ground to the edges, its figures inside.
    expect(read("components/run/RunBottomSheet.tsx")).toContain(
      "rounded-t-[28px] pl-[var(--safe-left)] pr-[var(--safe-right)]"
    );
    expect(read("pages/RunSummary.tsx")).toMatch(
      /paddingLeft: "var\(--safe-left\)",\s*paddingRight: "var\(--safe-right\)"/
    );
  });

  it("pads every route rendered outside Layout", () => {
    const app = read("App.tsx");
    const start = app.indexOf("<Route element={<Layout />}>");
    expect(start, "App.tsx has no Layout route").toBeGreaterThan(-1);
    const end = closingRoute(app, start);
    const outside = app.slice(0, start) + app.slice(end);
    const paths = [...outside.matchAll(/path="([^"]+)"/g)]
      .map((m) => m[1])
      // The labs are not product surfaces; "*" is the signed-out and
      // setup fallback (Login and Onboarding pad already).
      .filter((p) => !p.startsWith("/dev/") && p !== "*");
    expect([...new Set(paths)].sort()).toEqual(
      Object.keys(OUTSIDE_LAYOUT).sort()
    );
    for (const [route, file] of Object.entries(OUTSIDE_LAYOUT)) {
      expect(read(file), `${route} (${file})`).toMatch(CLEARS_STATUS_BAR);
      // The iPhone Duo's side column: the file pads by both side insets,
      // or its page is the signed-out shell, which does.
      const text = read(file);
      const sides =
        (/--safe-left/.test(text) && /--safe-right/.test(text)) ||
        /ds-auth-shell/.test(text);
      expect(sides, `${route} (${file}) pads its sides`).toBe(true);
    }
    const shell = read("styles/components.css");
    const auth = shell.slice(shell.indexOf(".ds-auth-shell {"));
    expect(auth.slice(0, auth.indexOf("}"))).toMatch(
      /--safe-left[\s\S]*--safe-right|--safe-right[\s\S]*--safe-left/
    );
  });

  it("gives the skip link somewhere to land on every one of them", () => {
    const link = readFileSync(resolve(src, "../index.html"), "utf8");
    expect(link).toContain('href="#main-content"');
    expect(read("components/Layout.tsx")).toContain('id="main-content"');
    for (const file of PAGES_OUTSIDE_LAYOUT)
      expect(read(file), file).toContain('id="main-content"');
  });

  it("starts the live run's map controls and banners below the status bar", () => {
    const run = read("pages/Run.tsx");
    // The root, whatever the phase.
    expect(run).toMatch(
      /className=\{`fixed inset-0 z-50 flex flex-col pt-\[var\(--safe-top\)\]/
    );
    // The tracking map is full-bleed; nothing on it sits at a bare top-N.
    const map = run.slice(
      run.indexOf('className="fixed inset-0 z-50 text-white"')
    );
    const layer = map.slice(0, map.indexOf("<RunBottomSheet"));
    expect(layer).toContain("--map-overlay-top");
    expect(layer).not.toMatch(/\babsolute\b[^"]*\btop-\d/);
    expect(read("components/run/RunMap.tsx")).toContain(
      "top-[var(--map-overlay-top,0.5rem)]"
    );
  });

  it("a saved run's map says it has no tiles below its row of buttons, not under Share", () => {
    const page = read("pages/RunDetail.tsx");
    const map = page.slice(page.indexOf("ref={mapContainerRef}"));
    const box = map.slice(0, map.indexOf("<RunMap"));
    expect(box).toContain('"--map-overlay-top": "68px"');
  });
});
