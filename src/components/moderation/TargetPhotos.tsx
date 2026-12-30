import { ImageOff } from "lucide-react";
import { useActivityMedia } from "@/hooks/useActivityMedia";
import { activityMediaRef } from "@/lib/activityMedia";
import { targetPhotos, type ReportTarget } from "@/lib/moderation";

/** One photo, opening whole in a new tab. A session post's is read through
 *  the report (`readReportedActivityMedia`); a Space post's is a link that
 *  shows itself. */
function ReportedPhoto({
  url,
  reportId,
  alt,
}: {
  url: string;
  reportId: string;
  alt: string;
}) {
  const checked = activityMediaRef(url) !== null;
  const { ref, onError, failed, ...read } = useActivityMedia(
    checked ? url : null,
    reportId
  );
  const src = checked ? read.src : url;
  return (
    <span
      ref={ref}
      role={src ? undefined : "img"}
      aria-label={src ? undefined : alt}
      className="grid aspect-square place-items-center overflow-hidden rounded-lg bg-muted"
    >
      {src ? (
        <a href={src} target="_blank" rel="noreferrer" className="size-full">
          <img
            src={src}
            alt={alt}
            loading="lazy"
            decoding="async"
            onError={onError}
            className="size-full object-cover"
          />
        </a>
      ) : (
        failed && (
          <ImageOff
            aria-hidden="true"
            className="size-5 text-muted-foreground"
          />
        )
      )}
    </span>
  );
}

/** The photos on a thing under review, or nothing when it has none. */
export default function TargetPhotos({
  target,
  reportId,
  label,
  profile = false,
}: {
  target: ReportTarget | null;
  /** The report, or the held record, they are read through. */
  reportId: string;
  label: string;
  profile?: boolean;
}) {
  const photos = targetPhotos(target);
  if (photos.length === 0) return null;
  return (
    <ul aria-label={label} className="mt-2 grid grid-cols-4 gap-2">
      {photos.map((url, i) => (
        <li key={url}>
          <ReportedPhoto
            url={url}
            reportId={reportId}
            alt={
              profile
                ? "Reported profile photo"
                : `Reported post, ${i + 1} of ${photos.length}`
            }
          />
        </li>
      ))}
    </ul>
  );
}
