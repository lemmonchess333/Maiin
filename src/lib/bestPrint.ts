import "@/styles/archivo-cover.css";
import { THEME } from "./theme";
import { MARK_BAR, MARK_STEM } from "./brandMark";
import type { BestPrint } from "./historyFigures";
import type { DistanceUnit } from "./distanceUnits";
import { finishTimeLabel, paceLabel } from "./runLabels";

export function printLabels(
  record: BestPrint,
  unit: DistanceUnit,
  compare: boolean
) {
  const { meters, seconds, previousSeconds } = record;
  const delta =
    compare && previousSeconds
      ? Math.round(previousSeconds) - Math.round(seconds)
      : 0;
  return {
    distance: `${meters / 1000}K`,
    time: finishTimeLabel(seconds),
    pace: paceLabel((seconds * 1000) / meters, unit),
    improvement:
      delta > 0
        ? `${delta < 60 ? delta + "s" : finishTimeLabel(delta)} faster than ${finishTimeLabel(previousSeconds!)}`
        : "",
  };
}

/** Preview and export use exactly the pixels of this canvas. Draw only
 * the chosen photo's visible pixels, never its filename or metadata. */
export async function renderBestPrint(
  record: BestPrint,
  unit: DistanceUnit,
  compare: boolean,
  photo: File | null
) {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No canvas");
  const labels = printLabels(record, unit, compare);
  const display = 'italic 900 230px "Archivo Cover", sans-serif';
  const body = '600 48px "Barlow", sans-serif';
  await Promise.allSettled([
    document.fonts?.load(display),
    document.fonts?.load(body),
  ]);
  const coral = THEME.runningLight;
  ctx.fillStyle = THEME.bg;
  ctx.fillRect(0, 0, 1080, 1350);
  if (photo) {
    const url = URL.createObjectURL(photo);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const scale = Math.max(
        1080 / image.naturalWidth,
        1350 / image.naturalHeight
      );
      const w = 1080 / scale,
        h = 1350 / scale;
      ctx.drawImage(
        image,
        (image.naturalWidth - w) / 2,
        (image.naturalHeight - h) / 2,
        w,
        h,
        0,
        0,
        1080,
        1350
      );
    } finally {
      URL.revokeObjectURL(url);
    }
  } else {
    // Sweep of a running track, deliberately free of any route or place.
    ctx.lineWidth = 12;
    for (let i = 0; i < 8; i++) {
      ctx.beginPath();
      ctx.strokeStyle = i === 3 ? coral : coral + "57";
      ctx.ellipse(725, 288, 470 + i * 44, 174 + i * 44, -0.55, 0, 2 * Math.PI);
      ctx.stroke();
    }
  }
  const fade = ctx.createLinearGradient(0, 0, 0, 1350);
  fade.addColorStop(0, "rgba(0,0,0,.6)");
  fade.addColorStop(0.25, "rgba(0,0,0,0)");
  fade.addColorStop(0.62, "rgba(0,0,0,.64)");
  fade.addColorStop(1, "rgba(0,0,0,.95)");
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 1080, 1350);
  ctx.fillStyle = "white";
  ctx.save();
  ctx.translate(40, 32);
  ctx.scale(0.11, 0.11);
  ctx.fill(new Path2D(MARK_BAR));
  ctx.fill(new Path2D(MARK_STEM));
  ctx.restore();
  ctx.font = body;
  ctx.fillText("Tropos", 146, 104);
  ctx.font = 'italic 900 84px "Archivo Cover", sans-serif';
  ctx.fillText(labels.distance + " best", 64, 782, 950);
  ctx.font = display;
  ctx.fillText(labels.time, 48, 1007, 980);
  ctx.fillStyle = coral;
  ctx.fillRect(68, 1067, 944, 6);
  ctx.fillStyle = "white";
  ctx.font = '700 68px "Barlow", sans-serif';
  ctx.fillText(labels.pace, 68, 1179, 940);
  if (labels.improvement) {
    ctx.font = body;
    ctx.fillText(labels.improvement, 68, 1265, 940);
  }
  const png = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("PNG failed"))),
      "image/png"
    )
  );
  return new File([png], `Tropos-${labels.distance}.png`, {
    type: "image/png",
  });
}
