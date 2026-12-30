import type { ReportTarget } from "@/lib/moderation";
import type { ReportTargetType } from "@/lib/socialApi";

/** The words of a thing under review, as its readers had them. */
export default function TargetWords({
  type,
  target,
}: {
  type: ReportTargetType | null;
  target: ReportTarget | null;
}) {
  if (!target) return "(target unavailable)";
  const t = target;
  if (type === "comment" || type === "space_post_comment")
    return t.text || "(empty comment)";
  if (type === "user") return t.displayName || "(user)";
  // A Space post can have both, and the body is what was written: the
  // moderator reads the post as its readers did.
  if (type === "space_post") {
    if (!t.title || !t.body) return t.title || t.body || "(empty post)";
    return (
      <>
        <span className="block font-medium">{t.title}</span>
        <span className="block">{t.body}</span>
      </>
    );
  }
  if (type === "segment") return t.name || "(segment)";
  return (
    t.caption ||
    t.workoutName ||
    t.runName ||
    `(${t.type || "activity"} with no caption)`
  );
}
