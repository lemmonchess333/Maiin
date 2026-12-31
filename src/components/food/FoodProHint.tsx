import { useState } from "react";
import ProHint from "@/components/paywall/ProHint";
import { readString, writeString } from "@/lib/localStore";

/**
 * FoodProHint — one quiet line that says photo logging is part of Pro,
 * and where Pro is. It sat under the composer; since 28 November 2026 it
 * is Food's one Pro offer at the foot of the page when the personal
 * target card is not due (`FoodProOffer`; owner: one Pro prompt a
 * screen, below the main content).
 *
 * This replaces FoodProStrip: a muted card with a filled purple button,
 * rendered ABOVE the composer for every post-trial free user, saying
 * "Photo logging is a Pro feature · Your free trial has ended". The
 * scanner carries the gate itself (a free account's Scan opens it on
 * Barcode, and its photo tabs show the Pro offer), so the strip was the
 * same message twice, and the louder copy — and it pushed the page's
 * primary action, the composer, into the lower half of the screen.
 * Owner call from the Food options page: the gate carries it.
 *
 * So: a text-micro line, a lock glyph, the link, and a dismiss that
 * persists on this device (`ProHint`). No "your trial has ended" — the observation
 * is true and the register is a shame-nag; the house voice states what
 * is, not what was missed. A Pro account whose reads ran low is
 * the quota caption's business (`ScanQuotaIndicator`), never this line's.
 *
 * Dismissal is a DEVICE preference, like the calorie ring's mode: it
 * is not a fact about the account, and a shared phone sharing it costs
 * nothing.
 */
const DISMISSED_KEY = "tropos.food.proHintDismissed";

interface Props {
  isPro: boolean;
  loading: boolean;
}

export default function FoodProHint({ isPro, loading }: Props) {
  const [dismissed, setDismissed] = useState(
    () => readString(DISMISSED_KEY) === "1"
  );
  if (loading || isPro || dismissed) return null;

  return (
    <ProHint
      to="/upgrade?from=food"
      event={{
        source: "food_page",
        featureKey: "ai_food_logging",
        platform: "web",
      }}
      onDismiss={() => {
        writeString(DISMISSED_KEY, "1");
        setDismissed(true);
      }}
      className="mt-1.5"
    >
      Photo logging is part of Pro
    </ProHint>
  );
}
