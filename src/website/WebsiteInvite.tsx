import { useEffect, useState } from "react";
import { Copy, UserPlus } from "lucide-react";
import { formatInviteCode } from "@/lib/inviteCode";
import { BEFORE_RELEASE } from "@/website/switches";
import { lookupInviterName } from "@/website/inviterName";

/**
 * A friend's invite on the website (Soc15): who sent it, once the server
 * says, and the code to copy before installing, because an iPhone does
 * not carry it from the browser into the app (docs/ios-invite-links.md).
 * One card over Home's headline, in ink on white, with one button: getting
 * the app is the badge's, under the headline.
 */
export default function WebsiteInvite({ code }: { code: string }) {
  const [inviter, setInviter] = useState<{
    code: string;
    name: string | null;
  } | null>(null);
  const [copyResult, setCopyResult] = useState<{
    code: string;
    message: string;
  } | null>(null);
  const name = inviter?.code === code ? inviter.name : null;

  useEffect(() => {
    let live = true;
    void lookupInviterName(code).then((found) => {
      if (live) setInviter({ code, name: found });
    });
    return () => {
      live = false;
    };
  }, [code]);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(formatInviteCode(code));
      setCopyResult({
        code,
        message: "Code copied. Keep it for setup after installing Tropos.",
      });
    } catch {
      setCopyResult({
        code,
        message:
          "Couldn’t copy. Touch and hold the code to select and copy it.",
      });
    }
  };

  return (
    <div className="site-card p-5 md:p-7">
      <div className="flex items-start gap-3.5">
        <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-muted">
          <UserPlus className="size-[22px]" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p role="status" className="text-xl font-bold text-balance">
            {name
              ? `${name} invited you to Tropos`
              : "A friend invited you to Tropos"}
          </p>
          <p className="mt-1">
            They’ll follow you once you’ve set up your plan.{" "}
            {BEFORE_RELEASE
              ? "Tropos isn’t on the App Store yet, so keep this code. When it is, paste it into “Invited by a friend?” during setup."
              : "Copy the code, get Tropos on your iPhone, then paste it into “Invited by a friend?” during setup."}
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <p className="rounded-[14px] bg-muted px-4 py-2 font-mono text-lg leading-7 font-semibold select-all">
          {formatInviteCode(code)}
        </p>
        <button
          type="button"
          className="site-button site-button--small"
          onClick={() => void copyCode()}
        >
          <Copy className="size-[18px]" aria-hidden="true" />
          Copy invite code
        </button>
        {/* Always here, so its words are read out as they arrive. */}
        <p role="status">
          {copyResult?.code === code ? copyResult.message : ""}
        </p>
      </div>
      <p className="site-small mt-4 text-muted-foreground">
        {!BEFORE_RELEASE &&
          "Got Tropos already? Tap the link in the message again, or open Social, then Find people. "}
        The code works for your account’s first 14 days.
      </p>
    </div>
  );
}
