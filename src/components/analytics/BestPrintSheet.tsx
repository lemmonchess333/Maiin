import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { Toggle } from "@/components/ui/Toggle";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import type { BestPrint } from "@/lib/historyFigures";
import { printLabels, renderBestPrint } from "@/lib/bestPrint";
import { shareFile } from "@/lib/shareFile";

type Preview = {
  key: string;
  photo: File | null;
  image?: { file: File; url: string };
};

export default function BestPrintSheet({
  records,
  close,
}: {
  records: BestPrint[];
  close: () => void;
}) {
  const unit = useDistanceUnit();
  const input = useRef<HTMLInputElement>(null);
  const [distance, setDistance] = useState("5000");
  const [photo, setPhoto] = useState<File | null>(null);
  const [compare, setCompare] = useState(true);
  const [preview, setPreview] = useState<Preview>();
  const [saveFailed, setSaveFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const record =
    records.find((r) => String(r.meters) === distance) ?? records[0];
  const labels = printLabels(record, unit, compare);
  const key = JSON.stringify(labels);
  const current =
    preview?.key === key && preview.photo === photo ? preview : undefined;
  const image = current?.image;
  const { meters, seconds, previousSeconds } = record;
  useEffect(() => {
    let closed = false;
    let url: string | undefined;
    void renderBestPrint(
      { meters, seconds, previousSeconds },
      unit,
      compare,
      photo
    )
      .then((file) => {
        if (closed) return;
        url = URL.createObjectURL(file);
        setPreview({ key, photo, image: { file, url } });
      })
      .catch(() => {
        if (!closed) setPreview({ key, photo });
      });
    return () => {
      closed = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [meters, seconds, previousSeconds, unit, compare, photo, key]);

  async function save() {
    if (!image || busy) return;
    setBusy(true);
    setSaveFailed(false);
    try {
      const outcome = await shareFile(image.file);
      setSaveFailed(outcome === "failed" || outcome === "blocked");
    } catch {
      setSaveFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <BottomSheet
      title="Share your best"
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <div className="min-h-0 space-y-3 overflow-y-auto px-4 pb-5">
        {records.length > 1 && (
          <SegmentedControl<string>
            ariaLabel="Best distance"
            value={String(meters)}
            options={records.map((r) => ({
              label: `${r.meters / 1000}K`,
              value: String(r.meters),
            }))}
            onChange={setDistance}
          />
        )}
        <div className="mx-auto grid aspect-[4/5] w-full max-w-[34dvh] place-items-center overflow-hidden rounded-2xl bg-muted">
          {image ? (
            <img
              className="w-full"
              src={image.url}
              alt={[
                labels.distance + " best",
                labels.time,
                labels.pace,
                labels.improvement,
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          ) : (
            <p className="p-3 text-sm" role="status">
              {current
                ? photo
                  ? "Can’t use that photo. Choose another or use stats only."
                  : "Couldn’t create your image."
                : "Preparing image…"}
            </p>
          )}
        </div>
        <input
          hidden
          type="file"
          accept="image/*"
          ref={input}
          aria-label="Photo for your best"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            if (file) setPhoto(file);
            e.currentTarget.value = "";
          }}
        />
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            variant="secondary"
            aria-pressed={!!photo}
            onClick={() => input.current?.click()}
          >
            <Camera aria-hidden className="mr-2 size-4" />
            {photo ? "Change photo" : "Choose photo"}
          </Button>
          <Button
            variant="secondary"
            aria-pressed={!photo}
            onClick={() => setPhoto(null)}
          >
            Stats only
          </Button>
        </div>
        {previousSeconds && (
          <div className="flex min-h-11 items-center justify-between gap-3 text-sm">
            Show improvement
            <Toggle
              label="Show improvement"
              checked={compare}
              onChange={() => setCompare(!compare)}
            />
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Your post’s audience settings won’t apply to this image.{" "}
          {photo &&
            "Location data is removed. Check faces and landmarks before sharing."}
        </p>
        {saveFailed && (
          <p role="alert" className="text-sm">
            Couldn’t save the image. Try again.
          </p>
        )}
        <Button
          variant="neutral"
          className="w-full"
          disabled={!image || busy}
          onClick={() => void save()}
        >
          Save image
        </Button>
      </div>
    </BottomSheet>
  );
}
