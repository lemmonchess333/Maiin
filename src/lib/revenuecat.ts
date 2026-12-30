/**
 * RevenueCat SDK lifecycle — IAP slice 2 (#1098 / EPIC #1096).
 *
 * iOS-only (Capacitor native). Web is a deliberate no-op: web monetisation is
 * the App-Store funnel (slice 7), not RevenueCat. The plugin is **dynamically
 * imported** so the web bundle never pulls in the native module — mirrors the
 * analyticsProvider web/native split (CLAUDE.md "build for the iOS app").
 *
 * Identity (ADR-0006 decision #3): the RevenueCat **App User ID === the
 * Firebase uid**, so a user's entitlement follows their account across devices
 * and a subscription is bound to the account that bought it. `configure` + log
 * in on sign-in; log out on sign-out (wired via useRevenueCatIdentity).
 *
 * SCAFFOLD STATE: every call is a guarded no-op until BOTH
 *   1. `VITE_REVENUECAT_IOS_KEY` is set (the RC public `appl_…` key), and
 *   2. `npx cap sync ios` has added the native plugin to the Xcode project,
 * per docs/iap/revenuecat-setup.md. So this lands safely behind the existing
 * purchase path and activates only once the operator foundation (#1097) exists.
 */
import { Capacitor } from "@capacitor/core";
import { logger } from "./logger";
import { traceBoot } from "./bootTrace";
import type { StorePrice } from "./proPlans";
import { PENDING_MESSAGE, type PurchasePending } from "./checkoutFlow";

export type { PurchasePending };

const RC_PUBLIC_KEY = import.meta.env.VITE_REVENUECAT_IOS_KEY as
  string | undefined;

/** RevenueCat only runs on the native iOS shell, and only once the public key
 *  is provisioned. Everything below short-circuits to a no-op otherwise. */
export function isRevenueCatEnabled(): boolean {
  return Capacitor.isNativePlatform() && !!RC_PUBLIC_KEY;
}

let configured = false;
/** The set-up under way, shared: the identity hook at sign-in and a
 *  purchase's account check can both ask for it. */
let configuring: Promise<void> | null = null;
/** Settles the first time the SDK is set up, for the reads below that may
 *  be asked for before sign-in has set it up (a paywall opened at once). */
let markConfigured: () => void = () => {};
const configuredOnce = new Promise<void>((resolve) => {
  markConfigured = resolve;
});

/** How long a read that needs the SDK waits for sign-in to set it up, and
 *  how long it waits for the store's answer, ms. A Tropos heuristic: the
 *  set-up and an offerings fetch take well under a second on a phone, and a
 *  paywall that waits longer should say the store didn't answer and offer
 *  to try again rather than hold a placeholder for good. */
export const STORE_READ_TIMEOUT_MS = 10_000;

/** Resolves with `value` after `ms`, unless `work` settles first. */
function within<T, F>(work: Promise<T>, ms: number, value: F): Promise<T | F> {
  return new Promise<T | F>((resolve, reject) => {
    const timer = setTimeout(() => resolve(value), ms);
    work.then(
      (result) => {
        clearTimeout(timer);
        resolve(result);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

/** Whether the SDK is set up, waiting up to `STORE_READ_TIMEOUT_MS` for
 *  sign-in to set it up first. The store's reads fail before then, and a
 *  read that fails is one the person sees fail. */
async function whenConfigured(): Promise<boolean> {
  if (configured) return true;
  await within(configuredOnce, STORE_READ_TIMEOUT_MS, undefined);
  return configured;
}

/**
 * Whether the SDK is set up for a read, setting it up as `appUserID` when
 * it is not, the way a purchase does (`boundTo`). Sign-in's set-up
 * (`useRevenueCatIdentity`) tries for five minutes and then stops, so a
 * read that only waited for it would fail for the rest of the session.
 * With no account to set up as, it waits for sign-in; the caller bounds
 * the wait.
 */
async function setUpForRead(appUserID?: string | null): Promise<boolean> {
  if (configured) return true;
  if (appUserID) {
    await configureRevenueCat(appUserID);
    return configured;
  }
  await configuredOnce;
  return configured;
}

/** What `within` hands back when the store's read ran out of time. */
const TIMED_OUT = Symbol("timed out");

/**
 * One RevenueCat call, timed into the step list a stalled or failed
 * purchase shows on the iPhone (bootTrace.ts). The first TestFlight
 * purchase sat on "Starting checkout…" with no Apple sheet
 * and nothing to say which call never answered.
 */
async function step<T>(name: string, work: () => Promise<T>): Promise<T> {
  const started = Date.now();
  traceBoot(`RevenueCat: ${name}`);
  try {
    const result = await work();
    traceBoot(`RevenueCat: ${name} done in ${Date.now() - started} ms`);
    return result;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    traceBoot(
      `RevenueCat: ${name} failed after ${Date.now() - started} ms (${reason})`
    );
    throw error;
  }
}

// Dynamic import keeps the native plugin out of the web bundle entirely.
// Resolves to a holder, never the plugin itself: a Capacitor plugin is a
// Proxy that answers every property, `then` included, so a promise resolved
// with it calls `Purchases.then()` on the native side ("not implemented on
// ios") and never settles. RevenueCat was never set up on the first
// TestFlight builds for exactly this; haptic.ts and
// systemChrome.ts hold their plugins the same way.
async function loadPurchases() {
  const mod = await import("@revenuecat/purchases-capacitor");
  return { Purchases: mod.Purchases };
}

/**
 * Configure the SDK once with the signed-in user's uid as the App User ID.
 * Idempotent — repeated calls (onAuthStateChanged fires several times per
 * sign-in, CLAUDE.md) after the first are no-ops.
 */
export async function configureRevenueCat(appUserID: string): Promise<void> {
  if (!isRevenueCatEnabled() || configured) return;
  configuring ??= (async () => {
    try {
      const { Purchases } = await loadPurchases();
      await step("set up", () =>
        Purchases.configure({ apiKey: RC_PUBLIC_KEY!, appUserID })
      );
      configured = true;
      markConfigured();
      logger.log("[RevenueCat] configured");
    } catch (err) {
      logger.error("[RevenueCat] configure failed", err);
    } finally {
      configuring = null;
    }
  })();
  await configuring;
}

/** Bind the RC identity to a Firebase uid on sign-in. Configures on first use,
 *  otherwise switches the App User ID (account switch on a shared device).
 *  Resolves whether RevenueCat now has this account (true with nothing to
 *  do), so useRevenueCatIdentity can try a failed one again. */
export async function rcLogIn(appUserID: string): Promise<boolean> {
  if (!isRevenueCatEnabled()) return true;
  try {
    if (!configured) {
      await configureRevenueCat(appUserID);
      // configureRevenueCat logs SDK failures without throwing. Report its
      // actual result so the identity hook can retry this same account.
      return configured;
    }
    const { Purchases } = await loadPurchases();
    await step("switch account", () => Purchases.logIn({ appUserID }));
    return true;
  } catch (err) {
    logger.error("[RevenueCat] logIn failed", err);
    return false;
  }
}

/** Clear the RC identity on sign-out (RC assigns a fresh anonymous id). */
export async function rcLogOut(): Promise<void> {
  if (!isRevenueCatEnabled() || !configured) return;
  try {
    const { Purchases } = await loadPurchases();
    await Purchases.logOut();
  } catch (err) {
    logger.error("[RevenueCat] logOut failed", err);
  }
}

/* ------------------------------------------------------------------ */
/* Slice 3 (#1099) — purchase, restore, localized prices              */
/* ------------------------------------------------------------------ */

/** Entitlement id — must match the RC dashboard entitlement created in
 *  docs/iap/revenuecat-setup.md Part B3 (lowercase `pro`). */
const PRO_ENTITLEMENT_ID = "pro";

/**
 * What an App Store purchase came to: exactly one of these (App1 Q20). A
 * sheet that finished is `bought` or `pending`, never `failed`. `price` is
 * the product's, as Apple's sheet showed it: the server keeps it for the
 * trial reminder's email, since RevenueCat holds no renewal price for a
 * trial.
 */
export type RcPurchaseOutcome =
  /** The `pro` entitlement is active on the returned CustomerInfo. */
  | { kind: "bought"; price?: StorePrice }
  /** The person dismissed Apple's sheet: not an error. */
  | { kind: "cancelled" }
  /** The store has the purchase and Pro is not active. */
  | { kind: "pending"; pending: PurchasePending; price?: StorePrice }
  /** Nothing was bought. `message` is a sentence for the person; `detail`
   *  the SDK's own text ("There was a problem with the App Store."), for
   *  logs and telemetry, never shown. */
  | { kind: "failed"; message: string; detail?: string };

/** What a restore came to. */
export interface RcRestoreOutcome {
  success: boolean;
  /** True when the `pro` entitlement is active on the returned
   *  CustomerInfo. */
  isProActive: boolean;
  /** A sentence for the person. */
  error?: string;
  /** RevenueCat keeps this Apple Account's Pro with another Tropos account. */
  otherAccount?: boolean;
  /** The SDK's own text, for logs and telemetry. Never shown. */
  detail?: string;
}

/** Best-effort cancellation detection. The RC SDK rejects a cancelled
 *  purchase with an error carrying `userCancelled` (and a readable code on
 *  some versions) — belt-and-braces on the message so a cancel never
 *  surfaces as a scary failure toast. */
function isUserCancelled(err: unknown): boolean {
  if (typeof err === "object" && err !== null) {
    const e = err as { userCancelled?: unknown; message?: unknown };
    if (e.userCancelled === true) return true;
    if (typeof e.message === "string" && /cancel/i.test(e.message)) return true;
  }
  return false;
}

/** The SDK's PAYMENT_PENDING_ERROR, which the plugin hands over as the
 *  rejection's `code` (`revenuecatPurchase.test.ts` holds it to the SDK's
 *  own list). */
const PAYMENT_PENDING_CODE = "20";

/** The SDK's RECEIPT_ALREADY_IN_USE_ERROR and
 *  RECEIPT_IN_USE_BY_OTHER_SUBSCRIBER_ERROR: this Apple Account's
 *  subscription is with another Tropos account. On a purchase they come
 *  after Apple's sheet, so the person may have paid. */
const OTHER_ACCOUNT_CODES: readonly unknown[] = ["7", "13"];

/** The `code` the plugin's rejection carries, when it is one of its. */
function sdkCode(err: unknown): unknown {
  return typeof err === "object" && err !== null
    ? (err as { code?: unknown }).code
    : undefined;
}

function isPaymentPending(err: unknown): boolean {
  return sdkCode(err) === PAYMENT_PENDING_CODE;
}

function isOtherAccounts(err: unknown): boolean {
  return OTHER_ACCOUNT_CODES.includes(sdkCode(err));
}

function hasProEntitlement(customerInfo: {
  entitlements: { active: Record<string, unknown> };
}): boolean {
  return customerInfo.entitlements.active[PRO_ENTITLEMENT_ID] !== undefined;
}

/**
 * Whether RevenueCat is this account, binding it first when it is not. A
 * failed log-in at sign-in (`useRevenueCatIdentity` tries again for five
 * minutes, then stops) left it on an anonymous id, and a purchase made then
 * did not reach the account (App1 Q20).
 */
async function boundTo(appUserID: string): Promise<boolean> {
  if (!configured) {
    await configureRevenueCat(appUserID);
    if (!configured) return false;
  }
  try {
    const { Purchases } = await loadPurchases();
    const before = await step("account check", () => Purchases.getAppUserID());
    if (before.appUserID === appUserID) return true;
    await step("switch account", () => Purchases.logIn({ appUserID }));
    const after = await Purchases.getAppUserID();
    return after.appUserID === appUserID;
  } catch (err) {
    logger.error("[RevenueCat] account check failed", err);
    return false;
  }
}

/**
 * Purchase the Pro subscription for a given App Store product id (the caller
 * owns the plan → product-id mapping; passing the id keeps this module free
 * of a purchaseProvider import and the cycle that would create), as the
 * account `appUserID`: the sheet opens only once RevenueCat is that account.
 *
 * Flow per RC docs: fetch the current Offering, find the package whose store
 * product matches, `purchasePackage`, then read the entitlement off the
 * returned CustomerInfo — RC has already verified the transaction with Apple
 * by the time this resolves, so no client-side receipt handling exists here.
 */
export async function rcPurchase(
  productId: string,
  appUserID: string
): Promise<RcPurchaseOutcome> {
  if (!isRevenueCatEnabled()) {
    return {
      kind: "failed",
      message: "Purchases are not available in this build.",
    };
  }
  try {
    traceBoot(`RevenueCat: buying ${productId} (set up: ${configured})`);
    if (!(await boundTo(appUserID))) {
      // Bought now, it would be an anonymous id's, not this account's.
      return {
        kind: "failed",
        message: "Couldn’t start checkout. Try again.",
        detail: "RevenueCat is not signed in as this account",
      };
    }
    const { Purchases } = await loadPurchases();
    const offerings = await step("plans for the purchase", () =>
      Purchases.getOfferings()
    );
    const pkg = offerings.current?.availablePackages.find(
      (p) => p.product.identifier === productId
    );
    traceBoot(
      `RevenueCat: ${offerings.current?.availablePackages.length ?? 0} plans in the current offering; ${pkg ? "found" : "not found"} ${productId}`
    );
    if (!pkg) {
      // Almost always an operator mismatch: ASC product id vs RC product vs
      // the hardcoded APPLE_PRODUCT_IDS (setup doc warns they must be
      // verbatim). Surface it plainly rather than a generic failure.
      logger.error("[RevenueCat] product not in current offering", productId);
      return {
        kind: "failed",
        message: "This plan isn’t available right now. Try again later.",
      };
    }
    const result = await step("Apple purchase sheet", () =>
      Purchases.purchasePackage({ aPackage: pkg })
    );
    const { priceString, price, currencyCode } = pkg.product;
    const shown = { priceString, price, currencyCode };
    if (!hasProEntitlement(result.customerInfo)) {
      // The sheet finished, so the store has the purchase. Calling it a
      // failure asks the person to pay for something they already bought.
      logger.error("[RevenueCat] purchase completed without pro entitlement");
      return { kind: "pending", pending: "entitlement", price: shown };
    }
    return { kind: "bought", price: shown };
  } catch (err) {
    if (isUserCancelled(err)) return { kind: "cancelled" };
    if (isPaymentPending(err)) return { kind: "pending", pending: "approval" };
    if (isOtherAccounts(err)) {
      logger.error("[RevenueCat] purchase is another account's", err);
      return { kind: "pending", pending: "other-account" };
    }
    logger.error("[RevenueCat] purchase failed", err);
    return {
      kind: "failed",
      message: "Couldn’t complete the purchase. Try again.",
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

/** Restore prior purchases via RC (replaces the hand-rolled
 *  original-transaction-id flow on the RC path). */
export async function rcRestore(appUserID?: string): Promise<RcRestoreOutcome> {
  if (!isRevenueCatEnabled()) {
    return {
      success: false,
      isProActive: false,
      error: "Restore is not available in this build.",
    };
  }
  try {
    const ready = appUserID ? await boundTo(appUserID) : await whenConfigured();
    if (!ready) {
      return {
        success: false,
        isProActive: false,
        error: "Couldn’t restore your purchases.",
        detail: appUserID
          ? "RevenueCat is not signed in as this account"
          : "RevenueCat is not configured",
      };
    }
    const { Purchases } = await loadPurchases();
    const { customerInfo } = await Purchases.restorePurchases();
    const isProActive = hasProEntitlement(customerInfo);
    return isProActive
      ? { success: true, isProActive: true }
      : {
          success: false,
          isProActive: false,
          error: "No prior purchases found.",
        };
  } catch (err) {
    logger.error("[RevenueCat] restore failed", err);
    const otherAccount = isOtherAccounts(err);
    return {
      success: false,
      isProActive: false,
      error: otherAccount
        ? PENDING_MESSAGE["other-account"]
        : "Couldn’t restore your purchases.",
      ...(otherAccount && { otherAccount }),
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Apple-localized prices keyed by product id from the current Offering, or
 * null when RC is disabled, the SDK can't be set up, the offerings are
 * unavailable or the whole read takes longer than `STORE_READ_TIMEOUT_MS`.
 * Each carries the string Apple's sheet shows AND the number and currency
 * behind it, e.g. `{"com.tropos.app.pro.monthly": {priceString: "$4.99",
 * price: 4.99, currencyCode: "USD"}}`, so the paywall can work out its
 * per-week figures and the saving in the storefront's currency. On the
 * iPhone the paywall prints these or no price at all (`useProPlanPrices`),
 * so null is a paywall that says the store didn't answer.
 *
 * `appUserID` is the signed-in account: when the SDK is not set up, the
 * read sets it up as that account (`setUpForRead`), so a paywall's Try
 * again works after sign-in's own set-up has stopped trying.
 */
export async function rcGetLocalizedPrices(
  appUserID?: string | null
): Promise<Record<string, StorePrice> | null> {
  if (!isRevenueCatEnabled()) return null;
  try {
    // One budget for the set-up and the store's answer together, so a
    // paywall's placeholder waits STORE_READ_TIMEOUT_MS at most, not that
    // for each step.
    const offerings = await within(
      (async () => {
        if (!(await setUpForRead(appUserID))) return null;
        const { Purchases } = await loadPurchases();
        return step("plans for the prices", () => Purchases.getOfferings());
      })(),
      STORE_READ_TIMEOUT_MS,
      TIMED_OUT
    );
    if (offerings === TIMED_OUT) {
      logger.error("[RevenueCat] prices read timed out");
      return null;
    }
    // Not set up: configureRevenueCat has logged why.
    if (!offerings) return null;
    const packages = offerings.current?.availablePackages;
    if (!packages || packages.length === 0) return null;
    const prices: Record<string, StorePrice> = {};
    for (const p of packages) {
      const { identifier, priceString, price, currencyCode } = p.product;
      prices[identifier] = { priceString, price, currencyCode };
    }
    return prices;
  } catch (err) {
    logger.error("[RevenueCat] offerings fetch failed", err);
    return null;
  }
}

/** RevenueCat's INTRO_ELIGIBILITY_STATUS values. Importing the enum would
 *  bring the plugin into the web bundle, which only loads it dynamically;
 *  revenuecatTrialEligibility.test.ts pins these against the enum. */
export const INTRO_STATUS = {
  ineligible: 1,
  eligible: 2,
  noIntroOffer: 3,
} as const;

/** The App Store's answer on a product's free trial for this Apple ID. */
export type StoreTrialEligibility = "eligible" | "ineligible" | "unknown";

/**
 * Whether this Apple ID can still take each product's free trial. Apple
 * gives one introductory offer per subscription group to an Apple ID,
 * whichever Tropos account is signed in, so the account's own record
 * (`isCheckoutTrialEligible`) can promise a trial to someone who had it
 * under another account. A product with no trial set up reads as
 * ineligible. "unknown" (RevenueCat couldn't tell) and a failed check
 * (null) are left to the caller.
 */
export async function rcTrialEligibility(
  productIds: readonly string[]
): Promise<Record<string, StoreTrialEligibility> | null> {
  if (!isRevenueCatEnabled()) return null;
  try {
    if (!(await whenConfigured())) return null;
    const { Purchases } = await loadPurchases();
    const statuses = await Purchases.checkTrialOrIntroductoryPriceEligibility({
      productIdentifiers: [...productIds],
    });
    const eligibility: Record<string, StoreTrialEligibility> = {};
    for (const id of productIds) {
      const status: number | undefined = statuses[id]?.status;
      eligibility[id] =
        status === INTRO_STATUS.eligible
          ? "eligible"
          : status === INTRO_STATUS.ineligible ||
              status === INTRO_STATUS.noIntroOffer
            ? "ineligible"
            : "unknown";
    }
    return eligibility;
  } catch (err) {
    logger.error("[RevenueCat] trial eligibility check failed", err);
    return null;
  }
}
