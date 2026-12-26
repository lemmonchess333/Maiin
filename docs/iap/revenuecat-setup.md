# RevenueCat + App Store Connect setup (IAP slice 1 / #1097)

Operator runbook for the monetisation foundation. **No app code** — this
produces the product IDs, keys, and entitlement that the code slices (#1098+)
consume. Follow it top-to-bottom; every decision is pre-made (per
[ADR-0006](../adr/0006-adopt-revenuecat-iap.md)) so you're not guessing.

**Prerequisites:** a paid Apple Developer account; the app's bundle id is
`com.tropos.app`.

These exact values are already hard-coded in the client
(`src/lib/purchaseProvider.ts`), so create them **verbatim** — a typo means the
store returns "product not found":

| Plan    | App Store product ID         | Entitlement |
| ------- | ---------------------------- | ----------- |
| Monthly | `com.tropos.app.pro.monthly` | `pro`       |
| Yearly  | `com.tropos.app.pro.yearly`  | `pro`       |

---

## Part A — App Store Connect

1. **Sign the Paid Apps agreement.** App Store Connect → **Business** → Agreements.
   IAP products stay "Missing Metadata"/unusable until the Paid Applications
   agreement is **active** (and banking + tax forms are filled). Do this first —
   it's the most common "my products don't show up" cause.

2. **Create the app record** (if not already) for bundle id `com.tropos.app`.

3. **Create a subscription group.** App → **Subscriptions** → create a group,
   e.g. **"Tropos Pro"**. (Monthly + Yearly live in the _same_ group so a user
   can upgrade/downgrade between them and only ever holds one.)

4. **Create the two auto-renewable subscriptions** in that group, with the
   **exact** product IDs above:
   - `com.tropos.app.pro.monthly` — duration **1 month**
   - `com.tropos.app.pro.yearly` — duration **1 year**
   - Set the UK base price of each: **£8.99** a month and **£39.99** a year, the
     prices in `src/lib/proPlans.ts`, and let App Store Connect work out the
     other storefronts from them. Add a localised display name + description for
     each (required before review).

5. **Add the free-trial introductory offer.** On **each** product → Introductory
   Offer → **Free**, duration **7 days**, for **New subscribers**.
   - _Decision (#1097): intro offer is configured **per-product** (each of the
     two products carries its own 7-day free trial), not per-group — App Store
     introductory offers are a per-subscription setting._
   - This replaces the old no-card 7-day onboarding grant (closes the M2
     trial-farming finding — slice 6).

6. **Generate the In-App Purchase key for RevenueCat.** Users & Access →
   **Integrations** (or **Keys**) → **In-App Purchase** → generate a key.
   Download the `.p8` (you can only download it once) and note the **Key ID** +
   your **Issuer ID**. RevenueCat needs all three to read your products + receive
   App Store Server Notifications.

---

## Part B — RevenueCat

1. **Create a RevenueCat account + project** (free tier is fine for launch).

2. **Add an App** to the project → platform **App Store** → bundle id
   `com.tropos.app`. Upload the **`.p8` In-App Purchase key** + Key ID + Issuer
   ID from A6 so RC can validate receipts and ingest Apple notifications.

3. **Create the Entitlement** named **`pro`** (lowercase — the code checks
   `subscriptionTier === "pro"`).

4. **Create the Products** in RC for `com.tropos.app.pro.monthly` and
   `…pro.yearly`, and **attach both to the `pro` entitlement**.

5. **Create an Offering** (e.g. the default `default`) with two **Packages**:
   - a **Monthly** package → `com.tropos.app.pro.monthly`
   - an **Annual** package → `com.tropos.app.pro.yearly`
     (Slice 2's code reads the current Offering's packages to render the paywall,
     so you can re-price/swap products later without an app update.)

6. **Set the transfer behaviour deliberately** (Project settings → "Restore
   behavior" / transfer behaviour).
   - _Decision (#1097): choose **"Keep subscription with the original App User
     ID"** (i.e. do NOT auto-transfer to a new App User ID on conflict)._
   - Rationale: our App User ID = the Firebase `uid`. A subscription should stay
     bound to the account that bought it; auto-transfer would let a shared Apple
     ID silently move Pro between two Tropos accounts. This is the RC-native
     equivalent of the `appAccountToken` purchaser-binding the 2026-06 audit
     flagged.

7. **Collect the three keys:**
   - **Public SDK key** (Apple app → API keys, the `appl_…` public key) — goes
     in the **client** (Vite env).
   - **Webhook auth header secret** — a value _you_ choose; RC sends it on every
     webhook as the `Authorization` header. → **Secret Manager** (backend).
   - **REST API key** (Project → API keys, secret) — for the sync-on-purchase
     callable. → **Secret Manager** (backend).

8. **Configure the webhook** (Project → Integrations → Webhooks) pointing at the
   Cloud Function URL slice 3 will create
   (`https://us-central1-adaptive-fitness-af8bb.cloudfunctions.net/revenueCatWebhook`),
   with the `Authorization` header set to the secret from B7 (the bare secret or
   `Bearer <secret>`; the function accepts either). _(You'll paste the real URL
   after slice 3 deploys — fine to set this up last.)_

---

## Part C — where the keys live (so the code slices find them)

| Key                    | Home                                     | Name (slices will use)    |
| ---------------------- | ---------------------------------------- | ------------------------- |
| RC public SDK key      | Vite env (web build + native)            | `VITE_REVENUECAT_IOS_KEY` |
| RC webhook auth secret | Secret Manager (`defineSecret`)          | `REVENUECAT_WEBHOOK_AUTH` |
| RC REST API key        | Secret Manager (`defineSecret`)          | `REVENUECAT_REST_KEY`     |
| Sandbox Pro allow-list | Plain env var on both functions (no key) | `REVENUECAT_SANDBOX_UIDS` |

Provision the two backend secrets before slice 3 deploys (a deploy that
references an unprovisioned bound secret **fails** — that's the safety gate):

```bash
firebase functions:secrets:set REVENUECAT_WEBHOOK_AUTH
firebase functions:secrets:set REVENUECAT_REST_KEY
```

Then let the functions read each new secret. A deploy grants the functions'
account access to a secret it binds, but the CI deploy account isn't allowed
to grant it, so the first CI deploy after a new secret fails with
`Permission 'secretmanager.secrets.setIamPolicy' denied`. Grant it yourself
once per new secret, before that deploy: Google Cloud console → Secret
Manager → the secret → Permissions → Grant access → principal
`adaptive-fitness-af8bb@appspot.gserviceaccount.com`, role **Secret Manager
Secret Accessor**. Or from a terminal:

```bash
gcloud secrets add-iam-policy-binding REVENUECAT_REST_KEY \
  --member=serviceAccount:adaptive-fitness-af8bb@appspot.gserviceaccount.com \
  --role=roles/secretmanager.secretAccessor --project adaptive-fitness-af8bb
```

The deploy checks only the secret's own permission list, so a project-wide
role does not count. Found on the first deploy of these two secrets
(2026-09-29).

Check the result on each secret's **Permissions** tab, not by the console's
notice. "No change – principal already exists on the policy" can still be
showing from the secret you did before: on the second attempt the REST key
was granted and the webhook secret was not, though the notice had appeared
on the webhook secret's page.

The public key just goes in the Vite prod env (and the GitHub Actions build
env). **Never** put the webhook/REST secrets in Vite — they're server-only.

### Sandbox purchases: App Store open, web/Play held to listed uids

> **Updated 2026-12-14 (owner call):** App Store (`app_store`, `mac_app_store`)
> sandbox purchases now grant Pro for any account (`OPEN_SANDBOX_STORES` in
> `functions/lib/revenueCatEntitlement.js`), because only Apple-signed
> TestFlight, Xcode, and App Review binaries can produce Apple-verified sandbox
> receipts (production App Store builds cannot) and Apple auto-expires sandbox
> subscriptions after a few accelerated cycles. This prevents Guideline 2.1(b)
> rejections when App Review creates a fresh account and buys from setup's trial
> offer.

Web sandbox links (`rc_billing`, `stripe`, `paddle`, where anyone with the link
can use a test card) and Play (`play_store`) sandbox purchases still grant Pro
only when the buyer's Firebase uid is in `REVENUECAT_SANDBOX_UIDS`. For anyone
else on those stores the user stays free and the function logs
`revenueCat.sandbox_refused` with the uid. Unset or empty means no
non-App-Store sandbox purchase grants Pro to anyone. Production purchases are
unaffected.

It is a plain setting, not a secret, set the way `ADMIN_UIDS` is
(`functions/adminAuth.js`): as a repository variable that the functions
deploy writes into `functions/.env` (`scripts/write-functions-env.mjs`).
Find each uid in Firebase Console → Authentication → Users, then GitHub →
the repo → Settings → Secrets and variables → Actions → **Variables** →
New repository variable:

```text
REVENUECAT_SANDBOX_UIDS = <your uid>,<App Review demo uid>
```

and run Actions → **Deploy production** → Run workflow, which always
deploys the functions. Both functions read it, so both get it with every
other function. Two things about how firebase-tools treats plain env vars
(read from its deploy code, `inferDetailsFromExisting` in firebase-tools
15.30.2):

- **A deploy without a `functions/.env` keeps the variables each function
  already has.** The deploy writes the file only once at least one of the
  settings `write-functions-env.mjs` lists is set as a repository
  variable. A function a deploy creates for the first time, with no file,
  gets none.
- **A deploy with a `functions/.env` replaces the deployed functions'
  variables with the file's contents.** So once any of those settings is
  on GitHub, all of them belong there: one set some other way is unset by
  the next deploy, and the step's log names the settings it left out.

Adding or removing a uid means editing the variable and running Deploy
production again. Confirm the value in the Google Cloud console (Cloud
Functions → the function → Variables) before relying on it.

---

## Part W — the website's checkout (RevenueCat Billing on Stripe)

The owner chose this on 13 November 2026 (whole-app grill, Q77): Pro is sold on the website through RevenueCat Billing, with Tropos's own Stripe account as the payment gateway. RevenueCat adds no fee for the web; Stripe takes its card fee. A web purchase grants the same `pro` entitlement as the App Store, through the same webhook (`rc_billing` maps to the `stripe` subscription source in `functions/lib/revenueCatEntitlement.js`). Our own Stripe Checkout functions (`createCheckoutSession`, `stripeWebhook`) stay dormant until this has worked end to end, then are retired.

1. **RevenueCat → Project → Apps → + New → Web Billing (RevenueCat Billing).** Connect the Stripe account (or start with RevenueCat's claimable sandbox). Set the support email and the brand.
2. **Product.** One yearly subscription, **`com.tropos.app.pro.web.yearly`**, £39.99, **no free trial**, attached to the `pro` entitlement. It must not have the App Store's identifier: RevenueCat's REST API keeps one purchase per product identifier, so under a shared one a person paying Apple and paying here would show as one subscription, and the second payment would be hidden. The server knows it as `WEB_PRODUCT_ID` (`functions/lib/trialReminder.js`), and gives any other identifier Pro but no confirmation or reminder. RevenueCat does not let most product settings be changed after it is made, the grace period among them (how long Pro stays on after a renewal payment fails). The server follows whichever is set; RevenueCat retries the payment for up to 30 days either way, and Tropos emails the end on day 31. **No monthly product:** a monthly plan owes a reminder every six months in the UK, which is not built (`functions/lib/webSubscription.js`). Until 24 December 2026 this step asked for the App Store's two identifiers: if either was made for Web Billing, leave it out of the offering.
3. **Offering.** Add the product to the current offering as the package `$rc_annual` (`WEB_PACKAGE_IDS`). No `$rc_monthly` on the web.
4. **Funnels → Purchase Links → new link** for that offering. Success behaviour: **custom redirect** to `https://troposfit.com/account?checkout=success`. The page asks the server what the account has (`getWebAccount`) and says Pro is on only when the server says so; the parameter itself proves nothing. Terms checkbox on, linked to `https://troposfit.com/pro/information`. Withdrawal waiver **off**: the 14 days to cancel stay. Billing address "Always". Returning customers: "Show the success page". Redemption links off.
5. **Repository variables**, all under Settings → Secrets and variables → Actions → Variables:
   - `WEB_SELLER_ADDRESS`: the business address shown to buyers, one line with commas. It goes on `/pro/information` and in every confirmation email. Run the functions deploy after setting it, and check first that the other function settings are variables too: a functions deploy with any of them set replaces the whole set (Part C).
   - `VITE_WEB_ACCOUNT` = `on`: the account page, the information page and the website part of Terms section 4. Leave it on when sales stop, so nobody who has paid loses the way to cancel.
   - `REVENUECAT_WEB_PURCHASE_TOKEN` = the link's **production** token (the part after `https://pay.rev.cat/`): the switch that sells. Never the sandbox token: anyone with it subscribes free. Only the Firebase Hosting build reads it (`deploy-hosting.yml`); unset, nothing is for sale.

   The Hosting build refuses the token without the other two, and the account page without the address, which the information page shows with sales off too (`scripts/check-web-env.mjs`).

6. **Test with the sandbox URL** from the same page and a Stripe test card, signed in as a uid on `REVENUECAT_SANDBOX_UIDS` (a sandbox purchase grants Pro to nobody else). Never put the sandbox token on the live site.

**The emails are ours, not RevenueCat's.** The UK's subscription rules (DMCC Act 2024, from 1 January 2027) ask for the full information in writing before the service starts, two reminders before a yearly renewal, a cooling-off notice after it and a notice when the subscription ends. `revenueCat.js` sends the confirmation before it turns Pro on; the hourly `webSubscriptionSweep` sends the rest, 30 and 9 days before a renewal for the reminders, and whatever failed. `getWebAccount` is what the site asks before it offers Pro and after payment.

**Refunds.** Someone who asks within 14 days of paying, or of a renewal, gets the whole payment back: in RevenueCat, open the customer, refund the transaction (that ends Pro at once), and cancel the subscription so it does not renew. Do it within 14 days of their message. "Someone is paying for Pro twice" is an email to the alert inbox (`MODERATION_ALERT_EMAIL`, else support@troposfit.com) with the customer's id: refund and cancel the website one if both are paid for.

**Changing the price.** The checkout, the information page and the Terms promise an email at least 30 days before a new price applies to somebody who already pays, and nothing sends one. So never move existing subscribers to a new price in RevenueCat or Stripe until that email is built and has gone. Until then a new price is for new buyers only: change `WEB_YEARLY_PRICE` (`functions/lib/webSubscription.js`) and the app's own yearly price together. A renewal reminder says that the next payment is the same as the last, which is true only while this holds.

**Someone who deletes their Tropos account.** The app warns them that the card subscription goes on, and deleting does not cancel it. Until the server cancels it (the `REVENUECAT_V2_KEY` row in `docs/qa/pre-launch-backlog.md`), the alert inbox gets "Cancel a subscription: its Tropos account was deleted" with the customer's id, within about five minutes of the deletion: open that customer in RevenueCat and cancel the renewal by hand. "Someone was charged for Pro with no Tropos account" means that one was missed: refund the payment and cancel. RevenueCat also has an optional email before a yearly renewal (the Web Billing app, Billing tab); turn it on, since it goes to the address they paid with and does not need the Tropos account.

**Someone who paid through a link that wasn't theirs.** The payment link names the account that gets Pro, so a person can be sent one that belongs to somebody else and pay for them. Ask for their receipt, find the payment by it in RevenueCat, refund it and cancel that subscription. When the sandbox link is tested, open it once with another subscriber's id: if the success page shows that they already pay, reconsider the "Returning customers" setting.

**Selling to the EU and the US (owner, 13 November 2026).** On RevenueCat Billing, Tropos is the seller of record, so Tropos owes the tax: EU VAT from the first sale to an EU consumer (register for the non-Union One Stop Shop in one member state, file quarterly), UK VAT once registered, and US sales tax in each state once its threshold is passed (Stripe Tax can calculate and track thresholds, 0.5% a transaction where registered). The alternative is RevenueCat's **Paddle Billing** engine: Paddle is the seller of record and handles VAT and sales tax everywhere, chargebacks and buyer support, for about 5% + 50 cents. Paddle needs to approve the production domain. The app takes either: the same Purchase Link format, and a `paddle` purchase grants Pro and gets the trial reminder like an `rc_billing` one (`functions/lib/revenueCatEntitlement.js`, `functions/lib/trialReminder.js`). For Paddle, its API key needs **Customer portal sessions (Write)**, or customers cannot manage or cancel, and its portal's host has to join `PORTAL_HOSTS` on both sides.

The app builds the link as `https://pay.rev.cat/<token>/<uid>?package_id=…&email=…`, so the purchase belongs to the signed-in account. The address is there only when the account has verified it and it is not an Apple relay one, because RevenueCat lets nobody change it on the payment page; without it the buyer types one. The account page calls `getSubscriptionManagementUrl`, which returns RevenueCat's `management_url` for that account (for a web purchase, the customer portal, where they cancel or change their card). RevenueCat keeps one such link for the whole customer: it is empty once nothing is active, a refused renewal included, and with an App Store subscription live as well it can be Apple's. So while a website subscription can still charge, the server hands back only a link on RevenueCat's portal hosts (`PORTAL_HOSTS`, `functions/lib/webSubscription.js`), and otherwise says to write to support, who cancel it in RevenueCat. `getWebAccount` reads the same link and tells the page whether it is there (`portal`), so the page shows the button only where it opens, and the payment emails and support everywhere else, whatever turned Pro on. The payment emails RevenueCat sends carry a portal link of their own. The subscription's own link comes with `REVENUECAT_V2_KEY` (`docs/qa/pre-launch-backlog.md`).

## Acceptance checklist (#1097)

- [x] Paid Apps agreement active; banking/tax done
- [x] Subscription group + both Pro products live with the exact product IDs
- [x] 7-day free-trial introductory offer on each product (per-product, recorded)
- [x] RC project linked to App Store Connect via the `.p8` key
- [x] Entitlement `pro` + an Offering mapping both products as packages
- [x] Transfer behaviour set to "keep with original App User ID" (recorded)
- [ ] Public SDK key in Vite env; webhook auth secret + REST key in Secret Manager
- [x] (after slice 3) Webhook configured with the `Authorization` secret
- [x] (after slice 3, before submission) `REVENUECAT_SANDBOX_UIDS` on both
      functions holds your uid and App Review's demo account uid

STATUS 2026-11-07: everything above is done except the public SDK key,
which the owner adds as the GitHub secret `VITE_REVENUECAT_IOS_KEY`;
`deploy-ios.yml` now passes it to the build. The App Store app was added
to RevenueCat with a new In-App Purchase key named RevenueCat, the
webhook was checked (All apps, production and sandbox), and App Store
Connect's App Store Server Notifications point at RevenueCat's URL for
both production and sandbox. The EU trader status was still pending.

STATUS 2026-11-08: proven on a phone. On TestFlight build 12 the owner's
account bought Monthly in the sandbox, RevenueCat showed the `pro`
entitlement, the webhook delivered (200) and the Pro card read "You're on
Pro". Three things stood between the first build and that, in order:

1. **The app hung on its native plugins** (#3093): promises resolved with
   a Capacitor plugin never settle (CLAUDE.md, Common Gotchas). RevenueCat
   was never configured, so checkout sat on "Starting checkout…".
2. **The iOS app was not registered in Firebase App Check**, so every Auth
   request waited on a token that never came and sign-in failed at 30 s as
   "Network issue". Registered with App Attest; `appCheckNative.ts` also
   gives up on a token after 8 s so this can never block a request again.
3. **`REVENUECAT_REST_KEY` did not match the dashboard's key**: the
   webhook logged `revenueCatWebhook: sync failed` with `error: http-401`
   and RevenueCat showed the delivery "Retrying" with a 500. The fix is a
   new Secret Manager version holding the dashboard's "Tropos server" V1
   key (copy it from RevenueCat → API keys, no surrounding whitespace),
   then Deploy production, which always re-uploads the functions. The
   webhook's own retries, or its Retry button, then deliver.

A sandbox storefront can price in USD while Apple's sheet charges GBP:
the paywall read "$3.99" and the sheet "£3.99". That is the sandbox
account's storefront, not the app. RevenueCat's dashboard hides sandbox
data until its "Sandbox data" switch is on.

---

## What I build once you've done the above

- **Slice 2 (#1098):** `@revenuecat/purchases-capacitor` init + `logIn`/`logOut`
  on Firebase auth change (uid = App User ID). Needs only the **public key**, so
  I can scaffold it now and you drop the key in.
- **Slice 3 (#1099):** the real purchase flow through `purchaseProvider.ts`
  (client, #1454), plus the `revenueCatWebhook` function and the
  `syncRevenueCatEntitlement` callable (server, `functions/revenueCat.js`). Both
  re-read the subscriber from the REST API and write `subscriptionTier` /
  `subscriptionExpiresAt`, which also covers the lifecycle events slice 4
  planned. Needs the **webhook + REST secrets** before it merges; the RevenueCat
  row in `docs/qa/pre-launch-backlog.md` has the checks.
- **Slices 4–8:** lifecycle webhooks, restore/manage, the web "Get it on iOS"
  funnel, then the sandbox-device test that retires the hand-rolled Apple path.

> The one thing neither of us can skip: **slices 2–8 can only be truly verified
> on a real iOS sandbox device** (IAP doesn't run in a simulator), signed in to
> an account on `REVENUECAT_SANDBOX_UIDS`. On any other account a sandbox
> purchase leaves the user free by design. Everything lands mergeable behind
> the current path; slice 8 is the on-device sign-off.
