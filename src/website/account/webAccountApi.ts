/**
 * What the account pages ask Tropos's server, each a Cloud Function called
 * over its plain HTTPS protocol, as `inviterName.ts` calls one, so the
 * pages carry Firebase's sign-in and none of its other libraries: a POST of
 * `{ data }` with the sign-in's token, answered with `{ result }` or
 * `{ error: { status, message } }`.
 */
import type { WebAccount } from "@/website/account/webCheckoutState";

/** A first call to a sleeping function, and RevenueCat behind it. */
const TIMEOUT_MS = 20_000;

/** A refusal. `forPerson` is the server's own sentence, where it wrote one
 *  for the person to read. */
export class AccountApiError extends Error {
  readonly forPerson: string | null;
  constructor(message: string, forPerson: string | null = null) {
    super(message);
    this.name = "AccountApiError";
    this.forPerson = forPerson;
  }
}

/** The refusals whose message is written for the person
 *  (functions/revenueCat.js, functions/index.js). */
const FOR_PERSON = new Set([
  "FAILED_PRECONDITION",
  "RESOURCE_EXHAUSTED",
  "INVALID_ARGUMENT",
]);

async function call(
  name: string,
  data: Record<string, unknown>,
  token: string | null,
  fetchImpl: typeof fetch = (...args) => fetch(...args)
): Promise<unknown> {
  const project = import.meta.env.VITE_FIREBASE_PROJECT_ID ?? "";
  const response = await fetchImpl(
    `https://us-central1-${project}.cloudfunctions.net/${name}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ data }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }
  );
  const body = (await response.json().catch(() => null)) as {
    result?: unknown;
    error?: { status?: unknown; message?: unknown; details?: unknown };
  } | null;
  if (!response.ok || body?.error) {
    const status = String(body?.error?.status ?? response.status);
    const message = body?.error?.message;
    // The account-deletion lock is a failed precondition whose message
    // names the account, and it carries details; the others do not.
    const shown =
      FOR_PERSON.has(status) &&
      typeof message === "string" &&
      !body?.error?.details
        ? message
        : null;
    throw new AccountApiError(`${name}: ${status}`, shown);
  }
  return body?.result;
}

const oneOf = <T extends string>(value: unknown, of: readonly T[]) =>
  of.includes(value as T) ? (value as T) : undefined;

/** The server's answer, or an error: a half-read one must not become a
 *  price on screen for somebody who already pays. */
export function readWebAccount(raw: unknown): WebAccount {
  const a = (raw ?? {}) as Record<string, unknown>;
  const tier = oneOf(a.tier, ["free", "pro"]);
  const source = oneOf(a.source, ["none", "app_store", "web"]);
  if (typeof a.hasProfile !== "boolean" || !tier || !source)
    throw new AccountApiError("getWebAccount: an answer it cannot read");
  const about = (from: Record<string, unknown>) => ({
    period: oneOf(from.period, ["yearly", "monthly"]),
    expiresAt:
      typeof from.expiresAt === "string" &&
      !Number.isNaN(Date.parse(from.expiresAt))
        ? from.expiresAt
        : undefined,
  });
  return {
    hasProfile: a.hasProfile,
    tier,
    source,
    ...about(a),
    willRenew: typeof a.willRenew === "boolean" ? a.willRenew : undefined,
    trial: a.trial === true,
    payment: oneOf(a.payment, ["failed", "due"]),
    portal: a.portal === true,
    second: a.second === true,
    other:
      a.other && typeof a.other === "object"
        ? about(a.other as Record<string, unknown>)
        : undefined,
  };
}

export async function getWebAccount(token: string): Promise<WebAccount> {
  return readWebAccount(await call("getWebAccount", {}, token));
}

/**
 * The hosts RevenueCat's customer portal is reached on.
 *
 * A purchase's own `management_url` is on `api.revenuecat.com`
 * (`/rcbilling/v1/customerportal/{id}/portal`), and the page it opens is on
 * `billing.revenuecat.com`: a customer's post of January 2026, answered by
 * RevenueCat's staff,
 * https://community.revenuecat.com/sdks-51/rc-web-billing-get-management-url-with-token-directly-7296.
 * RevenueCat's API v2 reference has `billing.revenuecat.com` for the
 * authenticated link. No page of its docs names the first, so a sandbox
 * purchase has to prove it (docs/qa/pre-launch-backlog.md, "Cancel it").
 * The server hands back no other (`PORTAL_HOSTS`,
 * functions/lib/webSubscription.js).
 */
export const PORTAL_HOSTS = new Set([
  "api.revenuecat.com",
  "billing.revenuecat.com",
  "pay.rev.cat",
]);

/** A management link the page may follow: https, on RevenueCat's own
 *  hosts, and nothing else a wrong answer could name. */
export function isPortalLink(url: unknown): url is string {
  if (typeof url !== "string") return false;
  try {
    const { protocol, hostname, username } = new URL(url);
    return (
      protocol === "https:" && PORTAL_HOSTS.has(hostname) && username === ""
    );
  } catch {
    return false;
  }
}

/** The link to RevenueCat's portal, where a subscription bought here is
 *  cancelled and its card and invoices are. Asked for on the press and
 *  never kept: such a link works for a short time. */
export async function getManagementLink(token: string): Promise<string> {
  const answer = (await call("getSubscriptionManagementUrl", {}, token)) as {
    url?: unknown;
  } | null;
  if (!isPortalLink(answer?.url))
    throw new AccountApiError("getSubscriptionManagementUrl: no portal link");
  return answer.url;
}

/** Emails a link to set a password, if the address has an account. The
 *  same call the app's "Forgot password" makes. */
export async function sendPasswordLink(email: string): Promise<void> {
  await call("sendPasswordResetLinkCallable", { email }, null);
}
