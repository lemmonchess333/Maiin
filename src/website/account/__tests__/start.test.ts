import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  startAccount,
  type AccountControls,
  type AccountParts,
  type AccountView,
} from "@/website/account/start";
import { AccountApiError } from "@/website/account/webAccountApi";
import type { SiteUser } from "@/website/account/signedIn";
import type { WebAccount } from "@/website/account/webCheckoutState";

vi.mock("@/website/account/siteAuth", () => ({}));

const free: WebAccount = { hasProfile: true, tier: "free", source: "none" };
const web: WebAccount = {
  hasProfile: true,
  tier: "pro",
  source: "web",
  willRenew: true,
  expiresAt: "2027-12-24T00:00:00Z",
};
const NEW = "Thu, 24 Dec 2026 10:00:00 GMT";
const sam: SiteUser = {
  uid: "sam",
  email: "sam@example.com",
  emailVerified: true,
  createdAt: "Mon, 02 Mar 2026 10:00:00 GMT",
  lastSignInAt: NEW,
  token: async () => "token",
};

let views: AccountView[];
let tell: (user: SiteUser | null) => void;
let parts: AccountParts;
let controls: AccountControls;
const answer = vi.fn<() => Promise<WebAccount>>();
const now = () => views.at(-1)!;
const settle = () => vi.advanceTimersByTimeAsync(0);

function start(page: "buy" | "account", address = `/${page}`) {
  window.history.replaceState(null, "", address);
  controls = startAccount({ page, onSale: true }, (v) => views.push(v), parts);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("VITE_REVENUECAT_WEB_PURCHASE_TOKEN", "tok_test");
  views = [];
  answer.mockReset().mockResolvedValue(free);
  parts = {
    auth: {
      watchUser: (next) => {
        tell = next;
        return () => {};
      },
      signInWith: vi.fn(async () => ({ isNew: false })),
      returnedSignIn: vi.fn(async () => null),
      signInWithPassword: vi.fn(async () => ({ isNew: false })),
      signOutHere: vi.fn(async () => tell(null)),
      deleteJustMade: vi.fn(async () => tell(null)),
    },
    getWebAccount: answer,
    getManagementLink: vi.fn(async () => "https://pay.rev.cat/portal"),
    sendPasswordLink: vi.fn(async () => {}),
    go: vi.fn(),
  };
});
afterEach(() => {
  controls.stop();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("buying", () => {
  it("opens RevenueCat's page for this account, once the server says it is free again", async () => {
    start("buy");
    tell(sam);
    await settle();
    expect(now().state.s).toBe("ready");
    controls.pay();
    expect(now().state.s).toBe("leaving");
    controls.pay();
    await settle();
    expect(answer).toHaveBeenCalledTimes(2);
    expect(parts.go).toHaveBeenCalledExactlyOnceWith(
      "https://pay.rev.cat/tok_test/sam?package_id=%24rc_annual&email=sam%40example.com&skip_purchase_success=true"
    );
  });

  it("leaves out an address nobody has shown is theirs, so the buyer types one", async () => {
    start("buy");
    tell({ ...sam, emailVerified: false });
    await settle();
    controls.pay();
    await settle();
    expect(parts.go).toHaveBeenCalledExactlyOnceWith(
      "https://pay.rev.cat/tok_test/sam?package_id=%24rc_annual&skip_purchase_success=true"
    );
  });

  it("opens no payment page for Pro bought in the app since", async () => {
    start("buy");
    tell(sam);
    await settle();
    answer.mockResolvedValue({ ...web, source: "app_store" });
    controls.pay();
    await settle();
    expect(parts.go).not.toHaveBeenCalled();
    expect(now().state.s).toBe("hasApple");
  });

  it("opens no payment page when the account cannot be read", async () => {
    start("buy");
    tell(sam);
    await settle();
    answer.mockRejectedValue(new Error("down"));
    controls.pay();
    await settle();
    expect(parts.go).not.toHaveBeenCalled();
    expect(now().state.s).toBe("error");
  });

  it("drops an answer about the account that was signed in before", async () => {
    start("buy");
    let late: (a: WebAccount) => void = () => {};
    answer.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    tell(sam);
    await settle();
    tell({ ...sam, uid: "alex", email: "alex@example.com" });
    await settle();
    late(web);
    await settle();
    expect(now()).toMatchObject({
      state: { s: "ready" },
      email: "alex@example.com",
    });
  });
});

describe("back from paying", () => {
  it("asks five times, says it cannot see a payment, and looks once more on a press", async () => {
    start("account", "/account?checkout=success&app_user_id=sam");
    expect(window.location.search).toBe("?checkout=success");
    tell(sam);
    await settle();
    expect(now().state.s).toBe("confirming");
    await vi.advanceTimersByTimeAsync(29_000);
    expect(answer).toHaveBeenCalledTimes(4);
    expect(now().state.s).toBe("confirming");
    await vi.advanceTimersByTimeAsync(2000);
    expect(answer).toHaveBeenCalledTimes(5);
    expect(now().state.s).toBe("notSeen");
    controls.retry();
    expect(now().state.s).toBe("confirming");
    await settle();
    expect(answer).toHaveBeenCalledTimes(6);
    expect(now().state.s).toBe("notSeen");
  });

  it("says Pro is on when the server does, asks no more and clears the address", async () => {
    start("account", "/account?checkout=success");
    tell(sam);
    await settle();
    answer.mockResolvedValue(web);
    await vi.advanceTimersByTimeAsync(3000);
    expect(now().state.s).toBe("paid");
    expect(window.location.search).toBe("");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(answer).toHaveBeenCalledTimes(2);
  });
});

describe("signing in", () => {
  const fresh = { ...sam, createdAt: NEW };

  it("takes away an account the sign-in has just made, and says so", async () => {
    start("buy");
    tell(null);
    answer.mockResolvedValue({ ...free, hasProfile: false });
    parts.auth.signInWith = vi.fn(async () => {
      tell(fresh);
      return { isNew: true };
    });
    controls.signIn("google");
    await settle();
    expect(parts.auth.deleteJustMade).toHaveBeenCalledExactlyOnceWith("sam");
    expect(now()).toMatchObject({
      state: { s: "signedOut" },
      notice:
        "No Tropos account uses this Google Account. Accounts start in the iPhone app.",
    });
  });

  it("keeps an account it did not make, with no profile yet", async () => {
    start("buy");
    tell(null);
    answer.mockResolvedValue({ ...free, hasProfile: false });
    parts.auth.signInWith = vi.fn(async () => {
      tell(sam);
      return { isNew: false };
    });
    controls.signIn("apple");
    await settle();
    expect(parts.auth.deleteJustMade).not.toHaveBeenCalled();
    expect(now().state.s).toBe("noProfile");
  });

  it("says the same for a reset whether or not the address has an account", async () => {
    start("account");
    tell(null);
    controls.forgotPassword(" sam@example.com ");
    await settle();
    expect(now().notice).toBe(
      "If an account uses sam@example.com, a link to set a password is on its way."
    );
  });
});

it("asks for the management link on the press, and says so when there is none", async () => {
  answer.mockResolvedValue(web);
  start("account");
  tell(sam);
  await settle();
  expect(parts.getManagementLink).not.toHaveBeenCalled();
  controls.manage();
  await settle();
  expect(parts.go).toHaveBeenCalledWith("https://pay.rev.cat/portal");
  window.dispatchEvent(
    Object.assign(new Event("pageshow"), { persisted: true })
  );
  await settle();
  parts.getManagementLink = vi.fn().mockRejectedValue(new Error("no"));
  controls.manage();
  await settle();
  expect(now().problem).toMatch(/^Couldn’t open your subscription/);
});

it("shows the server's own words to somebody whose payment was refused", async () => {
  answer.mockResolvedValue({ ...web, willRenew: false, payment: "failed" });
  start("account");
  tell(sam);
  await settle();
  parts.getManagementLink = vi
    .fn()
    .mockRejectedValue(new AccountApiError("no link", "Write to support."));
  controls.manage();
  await settle();
  expect(now().state.s).toBe("unpaid");
  expect(now().problem).toBe("Write to support.");
});
