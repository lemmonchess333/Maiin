/**
 * PR Q (audit P0 #1/#2/#3 follow-up): pure helpers extracted from
 * index.js into a no-deps module so the test runner can import them
 * without booting firebase-admin.
 *
 * Each helper is a re-export of the original underscore-prefixed
 * version in index.js. index.js continues to define its own copies
 * for backwards compatibility — this module is the test surface and
 * the single source of truth going forward. If a helper needs
 * editing, update it here and have index.js delegate.
 */

/**
 * Prune timestamps to those still inside the rolling window.
 * Stamp comparison is `now - t < windowMs` so a 60s-old call inside
 * a 60_000ms window is just outside (pruned) — conservative on the
 * boundary in the caller's favour (rate limit clears one tick
 * faster).
 */
function pruneOldTimestamps(timestamps, now, windowMs) {
  if (!Array.isArray(timestamps)) return [];
  return timestamps.filter((t) => typeof t === "number" && now - t < windowMs);
}

/**
 * Compute the effective subscription tier from a user profile
 * doc's data. Pro paid > Pro trial > Free. Pure: no admin SDK.
 */
function computeEffectiveTier(userData, now = new Date()) {
  if (!userData) return "free";
  if (userData.subscriptionTier === "pro") {
    // Defence-in-depth, mirrors client getSubscriptionInfo: if
    // subscriptionExpiresAt has elapsed, treat as free even though the
    // tier is still "pro". A dropped Stripe/Apple expiry webhook can
    // strand a user at tier "pro" past their entitlement; without this
    // the server would keep serving Pro (e.g. paid AI compute)
    // indefinitely. Absent / unparseable timestamp = legacy doc / dev
    // override / lifetime — treat as active (matches the client's
    // fall-through).
    const expiresMs = userData.subscriptionExpiresAt
      ? Date.parse(userData.subscriptionExpiresAt)
      : NaN;
    if (!Number.isFinite(expiresMs) || expiresMs >= now.getTime()) {
      return "pro";
    }
    // else: expired — fall through to trial / free.
  }
  if (userData.trialExpiresAt) {
    const expiresAt = new Date(userData.trialExpiresAt);
    if (!isNaN(expiresAt.getTime()) && expiresAt > now) return "pro";
  }
  return "free";
}

/**
 * Build the Stripe price allowlist from environment variables.
 * Returns an object keyed by price ID; missing env vars are
 * silently omitted (fail-closed: price not in allowlist means
 * checkoutSession refuses to create it). Reads env at call time
 * so tests can mutate process.env before invocation.
 */
function getStripePriceAllowlist() {
  const monthly = process.env.STRIPE_PRICE_ID_MONTHLY;
  const yearly = process.env.STRIPE_PRICE_ID_YEARLY;
  const lifetime = process.env.STRIPE_PRICE_ID_LIFETIME;
  const allowlist = Object.create(null);
  if (monthly) allowlist[monthly] = { kind: "monthly", mode: "subscription" };
  if (yearly) allowlist[yearly] = { kind: "yearly", mode: "subscription" };
  if (lifetime) allowlist[lifetime] = { kind: "lifetime", mode: "payment" };
  return allowlist;
}

const PROD_STRIPE_RETURN_URL_ORIGINS = [
  "https://troposfit.com",
  "https://www.troposfit.com",
];

const STAGING_STRIPE_RETURN_URL_ORIGINS = ["https://lemmonchess333.github.io"];

const LOCAL_STRIPE_RETURN_URL_ORIGINS = [
  "http://localhost:4173",
  "http://localhost:5173",
  "http://127.0.0.1:4173",
  "http://127.0.0.1:5173",
];

// Capacitor/iOS origins are intentionally NOT in this allowlist.
// iOS subscriptions must use Apple IAP per App Store policy; a
// Stripe Checkout web flow inside the iOS WebView would risk app
// rejection. Do not add capacitor://localhost.
//
// Deploy-env split lives in getDefaultStripeReturnUrlOrigins below
// (was the previous FOLLOWUP item from the 2026-05-25 security
// audit; resolved by gating staging origins behind
// TROPOS_DEPLOY_ENV=staging).
//
// FOLLOWUP(payment-security): audit other endpoints accepting
//   client-controlled URLs (password reset, share links, OAuth
//   redirect, webhook callbacks).
function normalizeOriginEntry(entry) {
  try {
    const parsed = new URL(String(entry).trim());
    if (!["http:", "https:"].includes(parsed.protocol)) return null;
    return parsed.origin;
  } catch (_) {
    return null;
  }
}

function getDefaultStripeReturnUrlOrigins() {
  // Three deployment surfaces — different allowlists for each:
  //
  //   - emulator (FUNCTIONS_EMULATOR=true): prod + staging + local
  //     so a developer can checkout against any environment from
  //     their machine.
  //   - staging (TROPOS_DEPLOY_ENV=staging): prod + staging — the
  //     staging deploy serves the staging origin AND has to accept
  //     prod returns for any cross-env test flows.
  //   - production (default — no TROPOS_DEPLOY_ENV set, or any
  //     value other than "staging" / "emulator"): PROD ONLY.
  //
  // Fail-secure default: if the env var is missing / typo'd, we
  // get production-strict behaviour. A staging deploy that forgets
  // to set TROPOS_DEPLOY_ENV=staging is the safe failure mode (the
  // staging origin gets rejected, ops sees the rejection, fixes
  // config — no exfil / open-redirect exposure).
  //
  // Operators can still extend or replace via the
  // STRIPE_RETURN_URL_ORIGINS env var (see
  // getConfiguredStripeReturnUrlOrigins).
  //
  // Audit reference: `docs/audits/2026-05-25-security-audit.md`
  // finding #1.
  if (process.env.FUNCTIONS_EMULATOR === "true") {
    return [
      ...PROD_STRIPE_RETURN_URL_ORIGINS,
      ...STAGING_STRIPE_RETURN_URL_ORIGINS,
      ...LOCAL_STRIPE_RETURN_URL_ORIGINS,
    ];
  }
  if (process.env.TROPOS_DEPLOY_ENV === "staging") {
    return [
      ...PROD_STRIPE_RETURN_URL_ORIGINS,
      ...STAGING_STRIPE_RETURN_URL_ORIGINS,
    ];
  }
  // Production deploy or unrecognised deploy env — strict prod.
  return [...PROD_STRIPE_RETURN_URL_ORIGINS];
}

function getConfiguredStripeReturnUrlOrigins() {
  const raw = process.env.STRIPE_RETURN_URL_ORIGINS;
  if (!raw || !raw.trim()) return null;
  const normalized = raw.split(",").map(normalizeOriginEntry).filter(Boolean);
  return normalized.length ? [...new Set(normalized)] : null;
}

function getAllowedStripeReturnUrlOrigins() {
  return (
    getConfiguredStripeReturnUrlOrigins() || getDefaultStripeReturnUrlOrigins()
  );
}

/**
 * Validate Stripe Checkout return URLs before handing them to Stripe.
 * Checkout redirects are user-visible after payment/cancel, so
 * accepting arbitrary client-supplied URLs would let any authenticated
 * caller bounce a payment flow through a phishing domain.
 *
 * Defence-in-depth around the URL parser:
 *  - reject anything that isn't http/https (drops data:, vbscript:,
 *    file:, javascript:, protocol-relative `//evil.com`)
 *  - compare against `parsed.origin` (kills userinfo confusion
 *    `https://troposfit.com@evil.com`, suffix phishing
 *    `troposfit.com.evil.com`, non-default-port mismatch)
 *  - origin normalisation strips default ports and lowercases the
 *    scheme + host, so `HTTPS://Troposfit.COM:443` matches
 *    `https://troposfit.com`
 *  - Unicode lookalikes (full-width dots etc.) don't decompose to
 *    ASCII via the URL parser so they fail the allowlist lookup
 */
function isAllowedStripeReturnUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return false;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch (_) {
    return false;
  }
  if (!["http:", "https:"].includes(parsed.protocol)) return false;
  return getAllowedStripeReturnUrlOrigins().includes(parsed.origin);
}

/** Origin-only redaction for log fields. Returns null on parse
 *  failure so structured-log destinations don't capture raw
 *  untrusted strings. */
function safeOriginForLog(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return null;
  try {
    return new URL(rawUrl).origin;
  } catch (_) {
    return null;
  }
}

/**
 * Predicate: is this Origin header value one we permit to call the
 * payment endpoints from a browser?
 *
 * Reuses the Stripe return-URL allowlist (PROD + STAGING + emulator-
 * gated LOCAL) — same surface, same FUNCTIONS_EMULATOR gating, same
 * STRIPE_RETURN_URL_ORIGINS override semantics. If the two ever need
 * to diverge (different web origins for "where can we redirect after
 * payment" vs "which web app can call the function"), split them
 * then.
 *
 * Special case: undefined / missing Origin is permitted. Browsers
 * always send Origin on cross-origin XHR/fetch; only non-browser
 * callers (curl, server-to-server, native apps without a webview)
 * omit it. Bearer-token auth is the real access gate for those
 * callers, so CORS isn't the right layer to block them.
 */
function isAllowedAppOrigin(origin) {
  if (!origin) return true;
  if (typeof origin !== "string") return false;
  return getAllowedStripeReturnUrlOrigins().includes(origin);
}

/**
 * cors-config builder for the payment endpoints. Returns a config
 * object suitable for `require("cors")(getAppCorsOptions())`.
 *
 * Returning an Error from the origin callback (rather than
 * `cb(null, false)`) short-circuits the handler chain — the
 * disallowed origin gets a 500 from cors's error middleware,
 * the inner handler never runs, and the structured log captures
 * which origin was rejected. `cb(null, false)` would still run
 * the inner handler and rely on the browser to enforce, which
 * wastes compute on every disallowed call and leaves no
 * server-side signal.
 */
function getAppCorsOptions() {
  return {
    origin(origin, callback) {
      if (isAllowedAppOrigin(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error("Not allowed by CORS"));
    },
  };
}

/**
 * Every origin the Tropos client itself is served from. This is the
 * CORS allow-list for the Bearer-authenticated AI endpoints
 * (analyzeFood, analyzeFoodText), and it is deliberately a DIFFERENT
 * list from the payment one above: the native shells belong here
 * because the iOS and Android apps scan food, and they must stay off
 * the payment list because iOS billing goes through Apple.
 *
 * Static and environment-independent. The dev-server origins are
 * admitted in production because the dev build calls the DEPLOYED
 * functions (useFoodAnalysis.ts hard-codes the cloudfunctions.net
 * URLs); a page on a developer's own loopback is not reachable from
 * anyone else's browser, and Bearer auth is the access gate.
 *
 * Adding an origin: it must be a place the built app is actually
 * served from. Every entry names its surface.
 */
const CLIENT_APP_ORIGINS = Object.freeze([
  // Firebase Hosting — custom domain.
  "https://troposfit.com",
  "https://www.troposfit.com",
  // Firebase Hosting — the project's default sites (.firebaserc).
  "https://adaptive-fitness-af8bb.web.app",
  "https://adaptive-fitness-af8bb.firebaseapp.com",
  // GitHub Pages build.
  "https://lemmonchess333.github.io",
  // Capacitor shells. iOS serves the app from the capacitor scheme;
  // Android from the `androidScheme` in capacitor.config.ts.
  "capacitor://localhost",
  "https://localhost",
  // Vite dev server and `vite preview`, on both loopback hostnames.
  "http://localhost:5173",
  "http://localhost:4173",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:4173",
]);

/**
 * Predicate: may this Origin header value call the AI endpoints from a
 * browser or webview?
 *
 * Exact string match against CLIENT_APP_ORIGINS — no parsing, so a
 * path, a scheme downgrade or a suffix lookalike fails by
 * construction. A missing Origin is permitted for the same reason as
 * in isAllowedAppOrigin: only non-browser callers omit it, and Bearer
 * auth is the gate for them.
 */
function isAllowedClientAppOrigin(origin) {
  if (!origin) return true;
  if (typeof origin !== "string") return false;
  return CLIENT_APP_ORIGINS.includes(origin);
}

/**
 * cors-config builder for the AI endpoints. Returns a config object
 * suitable for `require("cors")(getClientAppCorsOptions())`.
 *
 * A disallowed origin is reported as an Error. The cors module hands
 * that Error to the wrapped handler as its `next` argument rather
 * than ending the response itself, so the handler MUST check that
 * argument and stop. A handler that ignores it runs the request with
 * no CORS headers — which the browser blocks from READING, but the
 * server has already executed.
 */
function getClientAppCorsOptions() {
  return {
    origin(origin, callback) {
      if (isAllowedClientAppOrigin(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error("Not allowed by CORS"));
    },
  };
}

/**
 * Closed set of return-path tokens the client is permitted to send.
 * The server builds the full Stripe success/cancel URL itself; the
 * client only chooses *which page in the app* to land on. This is the
 * post-#537 follow-up to "server-synthesize Stripe return URLs from a
 * closed set of returnPath values" — eliminating the client-supplied
 * URL surface altogether rather than locking it down harder.
 *
 * Adding a new entry point: add the token here AND make sure the
 * route exists in src/App.tsx. The set is intentionally tiny because
 * each entry represents a deploy-blessed landing page; do not grow
 * it casually.
 */
const ALLOWED_RETURN_PATHS = Object.freeze(["settings", "upgrade", "home"]);

const ALLOWED_CHECKOUT_OUTCOMES = Object.freeze(["success", "cancelled"]);

function getStripeReturnBaseUrl() {
  // Configurable per deploy. Trailing slash is normalised in so the
  // path concatenation below is invariant to how the env var was set.
  if (
    process.env.PUBLIC_APP_BASE_URL &&
    process.env.PUBLIC_APP_BASE_URL.trim()
  ) {
    const raw = process.env.PUBLIC_APP_BASE_URL.trim();
    return raw.endsWith("/") ? raw : `${raw}/`;
  }
  // FUNCTIONS_EMULATOR is "true" only when running via firebase
  // emulators:start. Mirrors the localhost gating on the return-URL
  // allowlist so a deployed prod function can never resolve the
  // checkout target to a developer's machine.
  if (process.env.FUNCTIONS_EMULATOR === "true") {
    return "http://localhost:4173/Maiin/";
  }
  // Production default — staging surface today (GitHub Pages).
  // Switch to https://troposfit.com/ once that origin is live.
  return "https://lemmonchess333.github.io/Maiin/";
}

/**
 * Build a Stripe Checkout return URL from a closed-set path token +
 * outcome. Returns null when either input is off-set — callers should
 * 400 in that case. The built URL still flows through
 * `isAllowedStripeReturnUrl` at the handler level as defence-in-depth:
 * if PUBLIC_APP_BASE_URL is misconfigured to a non-allowlisted origin,
 * the request is rejected at the validation gate rather than landing
 * the user on a Stripe redirect to nowhere.
 */
function buildStripeReturnUrl(path, outcome) {
  if (!ALLOWED_RETURN_PATHS.includes(path)) return null;
  if (!ALLOWED_CHECKOUT_OUTCOMES.includes(outcome)) return null;
  return `${getStripeReturnBaseUrl()}${path}?checkout=${outcome}`;
}

module.exports = {
  pruneOldTimestamps,
  computeEffectiveTier,
  getStripePriceAllowlist,
  isAllowedStripeReturnUrl,
  getAllowedStripeReturnUrlOrigins,
  safeOriginForLog,
  ALLOWED_RETURN_PATHS,
  ALLOWED_CHECKOUT_OUTCOMES,
  getStripeReturnBaseUrl,
  buildStripeReturnUrl,
  isAllowedAppOrigin,
  getAppCorsOptions,
  CLIENT_APP_ORIGINS,
  isAllowedClientAppOrigin,
  getClientAppCorsOptions,
};
