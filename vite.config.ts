import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import {
  shrinkFormFrames,
  shrinkHeroMotionSheets,
} from "./scripts/art/shrink-form-frames.ts";
import { universalLinksPlugin } from "./scripts/ios/universal-links.ts";
import {
  FIRST_PAINT_FONTS,
  WEBSITE_FIRST_PAINT_FONTS,
  firstPaintFontPreloads,
} from "./scripts/first-paint-fonts.ts";
import { websiteEntryPlugin } from "./scripts/website/websiteEntry.ts";
import { previewNoindexPlugin } from "./scripts/preview-noindex.ts";
import { openSourceLicencesPlugin } from "./scripts/open-source-licences.ts";

const isCapacitor = process.env.CAPACITOR_BUILD === "true";
// Firebase Hosting serves troposfit.com from the domain root. Since App1 Q52
// (owner, 15 Nov 2026) it serves the website, not the app: build with
// HOSTING_TARGET=firebase for the root-based website (websiteEntryPlugin).
// GitHub Pages serves the whole app under /Maiin/, the development surface.
const isFirebaseHosting = process.env.HOSTING_TARGET === "firebase";
/** This build is the website, not the app. */
const isWebsite = isFirebaseHosting && !isCapacitor;
/** This build is the app on GitHub Pages, the public preview. */
const isPagesPreview = !isFirebaseHosting && !isCapacitor;

/**
 * Plugin that emits `dist/TROPOS_E2E_BUILD_DO_NOT_DEPLOY` whenever
 * the build runs in test mode (`npm run build:e2e`). The GitHub
 * Pages deploy workflow greps dist/ for this string and aborts if
 * it sees it, so a stray E2E build can't ship to production.
 *
 * Why a separate file rather than a top-of-bundle `banner` string:
 * The minifier strips ordinary `/* *\/` comments. Even the
 * legal-comment `/*! *\/` form only survives in a subset of
 * chunks under Vite's defaults (`legalComments: "none"`). Emitting
 * a dedicated asset is invariant to minifier behaviour and shows
 * up as a single, obviously-named file in the dist tree.
 */
function e2eMarkerPlugin(): Plugin {
  return {
    name: "tropos-e2e-build-marker",
    apply: "build",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "TROPOS_E2E_BUILD_DO_NOT_DEPLOY",
        source:
          "TROPOS_E2E_BUILD_DO_NOT_DEPLOY\n" +
          "\n" +
          "Emitted by `vite build --mode=test` (npm run build:e2e). Sentinel for\n" +
          "the GitHub Pages deploy workflow which greps dist/ for this exact\n" +
          "string and aborts if found. The string is repeated in the body so\n" +
          "the deploy-guard `grep -R` matches contents, not just filenames.\n",
      });
    },
  };
}

/** Re-saves the exercise pictures in the build's output as lossy WebP
 * (`scripts/art/shrink-form-frames.ts`, Ship1): 335 MB of reviewed
 * lossless frames become about 32 MB in what ships, the iPhone app
 * included; `run-form` (same 360 pt stage) and `form-art/motion` flipbook
 * sheets are trimmed in place too. `public/` keeps the reviewed files untouched. */
function shrinkFormFramesPlugin(): Plugin {
  let outDir = "";
  return {
    name: "tropos-shrink-form-frames",
    apply: "build",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      const cacheDir = path.resolve(
        import.meta.dirname,
        "node_modules/.cache/tropos-form-frames"
      );
      const [formFrames, runForm, heroMotion] = await Promise.all([
        shrinkFormFrames(path.join(outDir, "form-frames"), { cacheDir }),
        shrinkFormFrames(path.join(outDir, "run-form"), { cacheDir }),
        shrinkHeroMotionSheets(path.join(outDir, "form-art", "motion"), {
          cacheDir,
        }),
      ]);
      const mb = (bytes: number) => (bytes / 1e6).toFixed(1);
      console.log(
        `form frames: ${formFrames.shrunk} of ${formFrames.files} re-saved, ${mb(formFrames.bytesBefore)} MB → ${mb(formFrames.bytesAfter)} MB`
      );
      if (runForm.files > 0) {
        console.log(
          `run form: ${runForm.shrunk} of ${runForm.files} re-saved, ${mb(runForm.bytesBefore)} MB → ${mb(runForm.bytesAfter)} MB`
        );
      }
      if (heroMotion.files > 0) {
        console.log(
          `hero motion: ${heroMotion.shrunk} of ${heroMotion.files} re-saved, ${mb(heroMotion.bytesBefore)} MB → ${mb(heroMotion.bytesAfter)} MB`
        );
      }
    },
  };
}

/** Preloads the font files the first screen draws with from
 * `dist/index.html` (`scripts/first-paint-fonts.ts`), so a first visit on
 * the web fetches them with the stylesheet instead of after it. */
function firstPaintFontsPlugin(): Plugin {
  let base = "/";
  return {
    name: "tropos-first-paint-fonts",
    apply: "build",
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        return firstPaintFontPreloads(
          Object.keys(ctx.bundle ?? {}),
          base,
          isWebsite ? WEBSITE_FIRST_PAINT_FONTS : FIRST_PAINT_FONTS
        );
      },
    },
  };
}

/** Debug tokens bypass device attestation. Read Vite's resolved env so this
 * also catches .env.local / mode files and native or custom-mode builds.
 * Never include the token value in an error or a build artifact. */
function releaseDebugTokenGuard(): Plugin {
  return {
    name: "tropos-release-debug-token-guard",
    apply: "build",
    configResolved(config) {
      if (config.env.VITE_APP_CHECK_DEBUG_TOKEN?.trim()) {
        throw new Error(
          "Refusing to build with VITE_APP_CHECK_DEBUG_TOKEN. Remove it from the build environment and .env files; use it only with the local development server."
        );
      }
    },
  };
}

/**
 * Transparently routes app imports of `firebase/firestore` and
 * `firebase/functions` through `firestoreMeter.ts` and `functionsMeter.ts`
 * in browser/iOS builds so every read, listener, and callable is measured
 * from one chokepoint with zero per-file churn. Vitest uses its own
 * `vitest.config.ts`, so existing module mocks are untouched.
 */
function telemetryMeterPlugin(): Plugin {
  const firestoreMeterPath = path.resolve(
    import.meta.dirname,
    "src/lib/firestoreMeter.ts"
  );
  const functionsMeterPath = path.resolve(
    import.meta.dirname,
    "src/lib/functionsMeter.ts"
  );
  const srcRoot = path.resolve(import.meta.dirname, "src") + path.sep;
  const testRoot = path.resolve(import.meta.dirname, "src/test") + path.sep;
  return {
    name: "tropos-telemetry-meter",
    enforce: "pre",
    resolveId(source, importer) {
      if (!importer) return null;
      const cleanImporter = path.resolve(importer.split("?")[0]);
      if (!cleanImporter.startsWith(srcRoot)) return null;
      if (cleanImporter.startsWith(testRoot)) return null;
      if (
        source === "firebase/firestore" &&
        cleanImporter !== firestoreMeterPath
      ) {
        return firestoreMeterPath;
      }
      if (
        source === "firebase/functions" &&
        cleanImporter !== functionsMeterPath
      ) {
        return functionsMeterPath;
      }
      return null;
    },
  };
}

/**
 * Function form so we can read the resolved Vite mode. `--mode=test`
 * builds (driven by `npm run build:e2e` and the emulator-tests
 * workflow) install the e2eMarkerPlugin. The marker is the second
 * half of a defence-in-depth chain — the first half being
 * Playwright's project-scoped bypassCSP, which only relaxes CSP in
 * the test browser context, never in the served artifact.
 */
export default defineConfig(({ mode }) => ({
  base: isCapacitor || isFirebaseHosting ? "/" : "/Maiin/",
  define: {
    // The browser bundle has no tour entry point. A signed app still has
    // to identify itself as TestFlight at runtime before the tour loads.
    "import.meta.env.TROPOS_NATIVE_REVISION": JSON.stringify(
      isCapacitor ? process.env.GITHUB_SHA?.slice(0, 8) || "local" : ""
    ),
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version || "1.1.0"),
    // The e2e build sells, as production does, so the specs see the paywall
    // with its prices and buttons: a build without the website's RevenueCat
    // token shows neither (canSellInThisBuild). A placeholder, never a real
    // token; an e2e bundle is refused by the hosting deploy.
    ...(mode === "test" && !process.env.VITE_REVENUECAT_WEB_PURCHASE_TOKEN
      ? {
          "import.meta.env.VITE_REVENUECAT_WEB_PURCHASE_TOKEN":
            JSON.stringify("e2e-placeholder"),
        }
      : {}),
  },
  plugins: [
    releaseDebugTokenGuard(),
    telemetryMeterPlugin(),
    universalLinksPlugin(process.env.IOS_APP_ID_PREFIX, isWebsite),
    // troposfit.com is the website, not the app (App1 Q52): the Hosting
    // build's index.html is website.html. Pages and the iPhone app keep
    // the app's index.html.
    websiteEntryPlugin(import.meta.dirname, isWebsite),
    previewNoindexPlugin(isPagesPreview),
    openSourceLicencesPlugin(import.meta.dirname, !isWebsite),
    shrinkFormFramesPlugin(),
    firstPaintFontsPlugin(),
    react(),
    tailwindcss(),
    ...(mode === "test" ? [e2eMarkerPlugin()] : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  build: {
    minify: "oxc",
    sourcemap: false,
    // Performance budget: warn if any chunk exceeds this limit (KB)
    // maplibre (~1MB) and barcode (~416KB) are already lazy-loaded in their own chunks
    chunkSizeWarningLimit: 1100,

    // Inline assets smaller than Vite's 4KB default, keep larger ones as
    // separate files, and never inline a font: index.html's CSP takes fonts
    // from 'self' only, so a font inlined as a data: URL is refused (the
    // old text face's extended-Cyrillic subset, 2.3KB, was). cspFonts.test.ts.
    assetsInlineLimit: (file) =>
      /\.(woff2?|ttf|otf|eot)$/i.test(file) ? false : undefined,

    rolldownOptions: {
      output: {
        // Rolldown keeps the code shared by several pages in small
        // chunks of its own rather than folding it into the entry, so a
        // cold start preloads about twenty small files where Rollup sent
        // three. The bytes are the same or fewer (check-dist-size).
        //
        // includeDependenciesRecursively is off: left on, a group claims
        // its package AND every module that package imports. recharts
        // imports shared utilities (clsx, react-is, tiny-invariant,
        // use-sync-external-store) that eager code imports too, which
        // gives the entry a static edge to the 400 KB charts chunk and
        // index.html then preloads it, with motion, body-highlighter and
        // firebase-analytics, on every cold start. Off, a group pins only
        // the modules chunkFor names; the shared ones stay with the code
        // that loads first.
        //
        // @capacitor-firebase/analytics (the native plugin) is not pinned:
        // analyticsProvider imports it dynamically, on native only, and
        // gets a lazy chunk of its own. The web SDK it falls back to is
        // pinned to firebase-analytics below, which is lazy too.
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            { name: chunkFor, priority: 20, debugName: "pinned packages" },
            // Collapse 110+ tiny ~200 B lucide-react icon files into one pure
            // leaf chunk (~44 KB raw / ~14 KB gzip). Lucide icons import only
            // React, so they can never create a static edge to any lazy feature.
            {
              name: "lucide-icons",
              test: /node_modules\/lucide-react\//,
              priority: 15,
              debugName: "lucide icons",
            },
            // Merge the tiny runtime modules already preloaded by index.html on
            // cold start into one chunk, eliminating a dozen sub-2 KB cold-start
            // fetches without moving any lazy code onto the critical path.
            {
              name: "core-runtime",
              test: (id: string) => CORE_RUNTIME_RE.test(id),
              priority: 14,
              debugName: "cold-start core runtime",
            },
            // Merge leaf shared non-entry UI primitives whose static imports
            // stay strictly inside vendor / lucide-icons / core-runtime /
            // ui-primitives (zero outgoing edges to feature chunks → zero cycles).
            {
              name: (id: string, ctx: MinimalChunkingContext) =>
                sharedAppChunkFor(id, ctx, "ui"),
              priority: 13,
              minShareCount: 2,
              debugName: "leaf shared UI primitives",
            },
            // Merge leaf shared non-entry helpers whose entire static import
            // closure stays inside vendor / lucide-icons / core-runtime /
            // app-leaf (zero outgoing edges to ungrouped chunks → zero cycles).
            {
              name: (id: string, ctx: MinimalChunkingContext) =>
                sharedAppChunkFor(id, ctx, "app"),
              priority: 12,
              minShareCount: 2,
              debugName: "leaf shared app helpers",
            },
          ].filter(
            (group) => !isWebsite || !APP_ONLY_GROUPS.has(group.debugName)
          ),
        },
      },
    },
  },
}));

/** The groups tuned to what the app's cold start and its tabs share. On the
 *  website they put the map library and the app's helpers in every page's
 *  first script for one or two pages' sake, so there the bundler places
 *  those modules itself. */
const APP_ONLY_GROUPS: ReadonlySet<string> = new Set([
  "cold-start core runtime",
  "leaf shared UI primitives",
  "leaf shared app helpers",
]);

/** The chunk a module is pinned to, or undefined to let Rolldown place it.
 *  Only packages are pinned: the app's own code follows its imports. */
function chunkFor(id: string) {
  if (!id.includes("node_modules")) return undefined;
  if (/node_modules\/(recharts|victory-vendor|d3-[^/]+)\//.test(id))
    return "charts";
  if (id.includes("node_modules/maplibre-gl/")) return "maplibre";
  if (id.includes("node_modules/three/")) return "three";
  // framer-motion / motion-dom / motion-utils are left unpinned so Rolldown
  // naturally splits `domAnimation` (loaded by MotionRoot) from `domMax`
  // drag/layout projection (loaded only by MotionMaxRoot on Food/Comments).
  if (id.includes("node_modules/date-fns/")) return "date-fns";
  if (id.includes("node_modules/@zxing/")) return "barcode";
  if (id.includes("node_modules/react-body-highlighter/"))
    return "body-highlighter";
  // firestore product code + its webchannel shim → firebase-db;
  // storage gets its own lazy chunk loaded only by photo/map upload flows.
  if (
    /node_modules\/(@firebase\/(firestore|webchannel-wrapper)|firebase\/firestore)\//.test(
      id
    )
  )
    return "firebase-db";
  if (/node_modules\/(@firebase\/|firebase\/)storage\//.test(id))
    return "firebase-storage";
  // The web push and web analytics SDKs, and the installations SDK
  // both of them use, each get a chunk of their own: the catch-all
  // below would put them in firebase-auth, which every cold start
  // loads, though each is reached only by a dynamic import (a web
  // push gesture or the signed-in listener; analytics once the app
  // has started, on the web) and the iPhone app reaches neither.
  if (id.includes("node_modules/@firebase/installations/"))
    return "firebase-installations";
  if (/node_modules\/(@firebase\/|firebase\/)messaging\//.test(id))
    return "firebase-messaging";
  if (/node_modules\/(@firebase\/|firebase\/)analytics\//.test(id))
    return "firebase-analytics";
  if (/node_modules\/(@firebase\/|firebase\/)functions\//.test(id))
    return "firebase-functions";
  if (/node_modules\/(@firebase\/|firebase\/|idb\/)/.test(id))
    return "firebase-auth";
  if (
    /node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(
      id
    )
  )
    return "vendor";
  // Micro-utils shared by BOTH the eager graph and lazy-pinned
  // libs (recharts et al). Left unpinned, the bundler's small-chunk
  // merging can host them INSIDE a lazy chunk (it merged clsx
  // into charts), which silently gives the entry a static edge
  // to that whole chunk — index.html then modulepreloads 403KB
  // of recharts on every cold start just to reach clsx. Pin
  // them to vendor (always eager) so a lazy chunk can never
  // become their host. If a future bundle-size audit shows a
  // lazy chunk back in index.html's modulepreload list, look
  // for a new shared micro-dep first.
  if (
    /node_modules\/(clsx|react-is|tiny-invariant|use-sync-external-store)\//.test(
      id
    )
  )
    return "vendor";
  return undefined;
}

const CORE_RUNTIME_RE =
  /\/src\/(?:lib\/(?:analyticsClient|analyticsProvider|analyticsRedaction|appCheck|appCheckNative|authLaunch|bootTrace|deviceRegion|firebaseApp|firebaseConfig|lifecycleAnalytics|localStore|logger|nativeAuth|platform|sessionStore|toast|toastDurations|usageAnalytics|utils|weightUnits)|components\/ui\/buttonClasses)\.[tj]sx?$/;

const SAFE_EXTERNAL_LEAF_RE =
  /node_modules\/(?:react|react-dom|react-router|react-router-dom|scheduler|clsx|tailwind-merge|lucide-react|sonner|react-is|tiny-invariant|use-sync-external-store)\//;

// The flight's files are shared by its two screens and by nothing the launch
// needs, so they travel with the flight (25 December 2026). The everyday foods
// and their weights travel with the typed-meal reader, the one thing that
// reads them: here they would load with nearly every screen.
const EXCLUDED_LEAF_RE =
  /\/src\/(?:lib\/(?:anatomyFigure|bodyRig|exercises|formArtCutouts|formMotion|releasedFormPlacards|foodDatabase|nlFoodParser|everydayFoods|foodMeasures|workoutTemplates|programEngine|spaceDefs|routeMapImage|basemap|maplibreWorker|auth|firebase|flyover|flyoverStyle|finishFlight)|hooks\/useFlightClock|components\/ui\/BottomSheet)\b/;

interface MinimalModuleInfo {
  isEntry?: boolean;
  importers?: readonly string[];
  dynamicImporters?: readonly string[];
  importedIds?: readonly string[];
}

interface MinimalChunkingContext {
  getModuleInfo(id: string): MinimalModuleInfo | null;
}

function isStaticEntryDep(
  startId: string,
  ctx: MinimalChunkingContext
): boolean {
  const seen = new Set<string>([startId]);
  const stack = [startId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    const info = ctx.getModuleInfo(id);
    if (!info) continue;
    if (info.isEntry) return true;
    for (const importer of info.importers ?? []) {
      if (!seen.has(importer)) {
        seen.add(importer);
        stack.push(importer);
      }
    }
  }
  return false;
}

function isCandidateInBucket(
  id: string,
  ctx: MinimalChunkingContext,
  kind: "ui" | "app"
): boolean {
  const matches =
    kind === "ui"
      ? /\/src\/components\/ui\/[^/]+\.[tj]sx?$/.test(id)
      : /\/src\/(?:lib|utils|hooks)\//.test(id);
  if (!matches) return false;
  if (CORE_RUNTIME_RE.test(id)) return false;
  if (EXCLUDED_LEAF_RE.test(id)) return false;
  const info = ctx.getModuleInfo(id);
  if ((info?.dynamicImporters?.length ?? 0) > 0) return false;
  if (isStaticEntryDep(id, ctx)) return false;
  return true;
}

/**
 * Strict sink-closure check: returns true iff EVERY static transitive
 * dependency of `startId` stays inside `{same bucket} ∪ core-runtime ∪
 * safe external leaf packages`. Because no module in the bucket can import an
 * ungrouped app chunk, the resulting chunk cannot participate in an ESM
 * circular-chunk initialization cycle.
 */
function isClosedLeaf(
  startId: string,
  ctx: MinimalChunkingContext,
  kind: "ui" | "app"
): boolean {
  const seen = new Set<string>([startId]);
  const stack = [startId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    const info = ctx.getModuleInfo(id);
    if (!info) continue;
    for (const dep of info.importedIds ?? []) {
      if (dep.startsWith("\0")) continue;
      if (SAFE_EXTERNAL_LEAF_RE.test(dep)) continue;
      if (CORE_RUNTIME_RE.test(dep)) continue;
      // UI primitives may also depend on closed app-leaf helpers without
      // introducing a cycle (edges only go ui-primitives → app-leaf, never back).
      const allowedDep =
        isCandidateInBucket(dep, ctx, kind) ||
        (kind === "ui" && isCandidateInBucket(dep, ctx, "app"));
      if (!allowedDep) return false;
      if (!seen.has(dep)) {
        seen.add(dep);
        stack.push(dep);
      }
    }
  }
  return true;
}

function sharedAppChunkFor(
  id: string,
  ctx: MinimalChunkingContext,
  kind: "ui" | "app"
): string | undefined {
  if (!isCandidateInBucket(id, ctx, kind)) return undefined;
  if (!isClosedLeaf(id, ctx, kind)) return undefined;
  return kind === "ui" ? "ui-primitives" : "app-leaf";
}
