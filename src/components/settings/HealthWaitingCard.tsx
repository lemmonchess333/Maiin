/**
 * What is waiting to reach Apple Health, why, and the way out (owner, 26
 * December 2026, DESIGN_DECISIONS §14ba). It is on the page only while
 * something is: a run saved in Tropos that Health does not have yet, a run
 * deleted in Tropos that Health still has, or access that was never given.
 *
 * The two kinds of waiting are not the same news, so only a list that is
 * all runs to add is "2 runs waiting"; anything else is "2 changes
 * pending", with what they are. The way through iPhone Settings is there
 * only when access is the reason, or may be: a build without connected
 * training cannot ask iOS which.
 */
import { useState } from "react";
import { CloudUpload } from "lucide-react";
import AttentionCard from "@/components/ui/AttentionCard";
import { Button } from "@/components/ui/Button";
import { HEALTH_SETTINGS_PATH } from "@/lib/healthSettingsPath";

/** Whether Tropos may write to Health: iOS does say, where it never says
 *  whether it may read. */
export type HealthWriteAccess = "ok" | "denied" | "ask" | "unknown";

const runs = (n: number) => (n === 1 ? "1 run" : `${n} runs`);

function waitingWords(adds: number, removes: number) {
  const total = adds + removes;
  if (total === 0)
    return {
      title: "Runs can’t be added yet",
      detail: "They stay saved in Tropos.",
    };
  if (removes === 0)
    return {
      title: `${runs(adds)} waiting`,
      detail:
        adds === 1
          ? "It’s saved in Tropos."
          : adds === 2
            ? "Both are saved in Tropos."
            : "All are saved in Tropos.",
    };
  return {
    title: `${total} ${total === 1 ? "change" : "changes"} pending`,
    detail:
      adds === 0
        ? `${runs(removes)} to remove from Apple Health.`
        : `${runs(adds)} to add, ${removes} to remove.`,
  };
}

function doneWords(adds: number, removes: number, added: boolean) {
  if (adds > 0 && removes === 0 && added)
    return {
      doneTitle:
        adds === 1
          ? "Run added"
          : adds === 2
            ? "Both added"
            : `All ${adds} added`,
      doneDetail:
        adds === 1
          ? "It’s in Apple Health now."
          : "They’re in Apple Health now.",
    };
  if (adds + removes === 0)
    return {
      doneTitle: "Apple Health is on",
      doneDetail: "New runs are added after they sync.",
    };
  return {
    doneTitle: "Apple Health is up to date",
    doneDetail: "Nothing is waiting.",
  };
}

export default function HealthWaitingCard({
  adds,
  removes,
  access,
  waiting,
  settled,
  added,
  sending,
  disabled,
  onOpenSettings,
  onAllow,
  onRetry,
}: {
  /** Runs Health does not have yet, and runs it still has. */
  adds: number;
  removes: number;
  access: HealthWriteAccess;
  waiting: boolean;
  /** It is no longer waiting because it was done, not because the person
   *  turned the choice off. */
  settled: boolean;
  /** Every run that was waiting to be added is in Health. */
  added: boolean;
  sending: boolean;
  disabled: boolean;
  onOpenSettings: () => void;
  onAllow: () => void;
  onRetry: () => void;
}) {
  /* What was waiting, for the words once nothing is. */
  const [last, setLast] = useState({ adds, removes });
  if (waiting && (last.adds !== adds || last.removes !== removes))
    setLast({ adds, removes });

  const going = sending && access === "ok" && adds + removes > 0;
  const { title, detail } = going
    ? {
        title: removes === 0 ? `Adding ${runs(adds)}` : "Making the changes",
        detail: removes === 0 ? "To Apple Health." : "In Apple Health.",
      }
    : waitingWords(adds, removes);

  const retry = (
    <Button
      key="retry"
      variant={access === "denied" ? "secondary" : "primary"}
      disabled={disabled}
      onClick={onRetry}
    >
      Try again
    </Button>
  );
  const settings = (
    <Button
      key="settings"
      variant={access === "denied" ? "primary" : "secondary"}
      onClick={onOpenSettings}
    >
      Open iPhone Settings
    </Button>
  );

  return (
    <AttentionCard
      state={waiting ? "waiting" : settled ? "done" : "none"}
      icon={CloudUpload}
      title={title}
      detail={detail}
      {...doneWords(last.adds, last.removes, added)}
      actions={
        going ? undefined : access === "ask" ? (
          <Button loading={sending} disabled={disabled} onClick={onAllow}>
            Allow access
          </Button>
        ) : access === "denied" ? (
          adds + removes > 0 ? (
            [settings, retry]
          ) : (
            settings
          )
        ) : access === "ok" ? (
          retry
        ) : (
          [retry, settings]
        )
      }
    >
      {going
        ? undefined
        : access === "denied"
          ? `Tropos isn’t allowed to ${removes > 0 ? "change Apple Health" : "add them"} yet. ${HEALTH_SETTINGS_PATH}`
          : access === "ask"
            ? "Your iPhone hasn’t asked you yet whether Tropos may add runs to Apple Health."
            : access === "ok"
              ? "This needs a connection. It goes by itself once you’re online."
              : `Check your connection, then try again. If that doesn’t help, Tropos may not be allowed to: ${HEALTH_SETTINGS_PATH[0].toLowerCase()}${HEALTH_SETTINGS_PATH.slice(1)}`}
    </AttentionCard>
  );
}
