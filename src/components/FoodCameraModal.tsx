import {
  DURATION_BASE,
  DURATION_FAST,
  DURATION_SLOW,
  EASE_OUT,
} from "@/lib/motion";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { m, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import {
  X,
  Image as ImageIcon,
  SwitchCamera,
  Camera,
  CameraOff,
  Flashlight,
  FlashlightOff,
  Keyboard,
  Lock,
  PenLine,
  ScanBarcode,
} from "lucide-react";
import Button from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Spinner } from "@/components/ui/Spinner";
import ScanProButton from "@/components/food/ScanProButton";
import BarcodeNumberEntry from "@/components/food/BarcodeNumberEntry";
import StepDetails from "@/components/StepDetails";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import {
  SCAN_STAGES_FOOD,
  SCAN_STAGES_LABEL,
  useScanStages,
} from "@/hooks/useScanStages";
import { useBackDismiss } from "@/lib/backDismiss";
import { stripDataUrlPrefix } from "@/lib/base64Helpers";
import { MAX_EDGE_PX } from "@/lib/foodPhotoStore";
import { blobToDataUrl, encodeJpeg } from "@/lib/imageEncode";
import { logger } from "@/lib/logger";
import { isNativePlatform } from "@/lib/platform";
import {
  detectBarcodeInImageNative,
  isNativeBarcodeScannerSupported,
  scanBarcodeNative,
} from "@/lib/nativeBarcodeScanner";
import { toast } from "@/lib/toast";
import { THEME } from "@/lib/theme";

type CaptureMode = "food" | "label";

/** The scanner's three modes: a meal photo, a barcode, a nutrition label. */
export type ScanMode = "food" | "barcode" | "label";
type TabMode = ScanMode;

/* The mode names: three short nouns, so the tabs read as a set. */
const MODE_TABS: ReadonlyArray<{ key: TabMode; label: string }> = [
  { key: "food", label: "Meal" },
  { key: "barcode", label: "Barcode" },
  { key: "label", label: "Label" },
];
const BARCODE_HINT = "Point at a barcode";

/** How long a found barcode holds its orange frame before the lookup
 *  covers it — long enough to see what was read. Skipped under reduced
 *  motion, like the photo scan's completion beat. */
const BARCODE_FOUND_HOLD_MS = 250;

/** How long a code whose lookup could not reach the database is passed
 *  over before it is looked up again. The reader reads a code in view
 *  about twice a second, so without a pause the failure would repeat on
 *  every read; after it, the product scans once the connection is back. */
const BARCODE_RETRY_MS = 3000;

/** Reads the barcode in a picked photo, on the device. A photo in Barcode
 *  mode is never an AI scan: it costs nothing and needs no Pro. Resolves
 *  null when the picture has no readable code. On iPhone this uses Apple
 *  Vision natively so the 425 kB JS decoder chunk never loads. */
async function decodeBarcodeFromDataUrl(
  dataUrl: string
): Promise<string | null> {
  if (isNativePlatform()) {
    const nativeCode = await detectBarcodeInImageNative(dataUrl);
    if (nativeCode !== undefined) return nativeCode;
  }
  const { BrowserMultiFormatReader } =
    (await import("@zxing/browser")) as unknown as {
      BrowserMultiFormatReader: new () => {
        decodeFromImageUrl: (
          url: string
        ) => Promise<{ getText?: () => string; text?: string }>;
      };
    };
  try {
    const result = await new BrowserMultiFormatReader().decodeFromImageUrl(
      dataUrl
    );
    const text = String(result.getText?.() ?? result.text ?? "").trim();
    return text || null;
  } catch {
    return null;
  }
}

/**
 * Camera state machine.
 *  - `idle`       — stream starting, video tag visible
 *  - `granted`    — stream live, user can shoot
 *  - `denied`     — user tapped Deny on the browser prompt (or OS-level)
 *  - `unavailable`— no camera device, or getUserMedia rejected for a
 *                   non-permission reason (driver error, in-use by another
 *                   tab, secure-context violation etc.)
 *
 * Pre-W1e the denied/unavailable branches silently called `onClose`,
 * which read as "the app is broken" — the camera modal would open for
 * a split second and vanish with no explanation. Now we render an
 * explicit fallback screen with recovery actions.
 */
type CameraState = "idle" | "granted" | "denied" | "unavailable";

/**
 * How a scan can fail. Drives the in-modal failure beat:
 *  - `no-food`  — the AI answered but found nothing identifiable
 *                 (a photo of the dog, the desk, your parents…)
 *  - `error`    — the request itself failed (network, server, auth)
 *  - `limit`    — the day's AI reads are used, so another photo cannot
 *                 work until they come back
 *  - `offline`  — pre-empted before the request: scanning needs a
 *                 connection, so we say so instantly instead of
 *                 burning the sweep on a fetch that must fail
 */
export type ScanFailureKind =
  | "no-food"
  | "error"
  | "limit"
  | "offline"
  /* A barcode the food database does not have. The scanner resolves on
     F2d's choice, Describe it or Type details, instead of a toast. */
  | "barcode-not-found"
  /* The database has the product and none of its figures: the same choice,
     with typing them first. */
  | "barcode-no-nutrition";

/**
 * Photo scanning is not on this account's tier (a free account: its
 * image-AI limit is 0). `onUpgrade` closes the scanner and opens the
 * Pro sheet.
 */
export type PhotoLock = { onUpgrade: () => void };

/**
 * AI analysis is off for this account: it answered "Not now" when asked,
 * or turned the switch off in Settings (src/lib/aiConsent.ts). Nothing is
 * sent to Google, so the photo tabs say so where the shutter would be,
 * with `onTurnOn` asking the same question the first scan asks. Barcode is
 * not AI and works as ever.
 */
export type AiOff = { onTurnOn: () => void };

/**
 * How a barcode lookup failed: the database answered and has no such
 * product ("not-found"), or it could not be asked ("unreachable":
 * offline, no connection, a server error).
 */
export type BarcodeLookupFailure = "not-found" | "unreachable";

type Props = {
  open: boolean;
  onClose: () => void;
  onCaptureBase64: (base64: string, mode: CaptureMode) => Promise<void>;
  /** Looks a read code up. A lookup that finds the product closes the
   *  scanner; one that fails says how, which decides whether the reader
   *  tries the same code again. */
  onBarcodeDetected: (raw: string) => Promise<BarcodeLookupFailure | void>;
  loading: boolean;
  /** The completion beat: analysis has LANDED and the parent is holding
   *  the modal open for a few hundred ms so the scan visibly resolves —
   *  frame tightens, laser gone, "Done" — instead of hard-cutting to
   *  the result. The reference apps all stage this moment; the hard cut
   *  was ours alone. */
  locked?: boolean;
  /** The failure beat: analysis ended with nothing to show. The scan
   *  RESOLVES in place — laser stops, corners go neutral, honest copy
   *  ("No food detected" / "Couldn't read this one" / "You're
   *  offline") with Retake + Type-it-instead right where the user is
   *  already looking. Pre-beat, every failure silently closed the
   *  modal mid-sweep and dumped the user on a page-level card they
   *  had to reorient to. The parent owns this state and clears it on
   *  retake / close. */
  failure?: ScanFailureKind | null;
  /** The user-facing reason behind an "error" failure — the server's
   *  own rate-limit / quota / auth copy, or the hook's mapped network
   *  lines. Replaces the generic "Might be the connection" sub-line so
   *  a rate-limited user is never told to retry a closed window. */
  failureDetail?: string | null;
  /** Fired by Retake in the failure state. The modal clears its held
   *  frame (so the live feed returns); the parent clears `failure`. */
  onScanRetry?: () => void;
  /**
   * Fired when the user taps "Type it instead" — from the
   * denied-permission fallback or the scan-failure beat. The parent
   * should close the modal and focus the NL input.
   */
  onRequestTypedInput?: () => void;
  /** A barcode with no match: describe the product in the composer
   *  (F2d's primary choice). */
  onDescribeProduct?: () => void;
  /** A barcode with no match: type the product's details from the pack,
   *  into the pantry under its code (F2d's second choice). */
  onTypeProductDetails?: () => void;
  /** Set when photo scanning is not on the account's tier. The scanner
   *  opens on Barcode, which is free; the photo tabs show the Pro offer
   *  where the shutter would be; and the photo library is offered only
   *  in Barcode mode, where a picked photo is read on the device rather
   *  than sent for AI analysis. */
  photoLock?: PhotoLock | null;
  /** Set when the account has turned AI analysis off. The photo tabs say
   *  so in place of the shutter and offer to turn it on; photo upload is
   *  offered only in Barcode mode, as for a locked account. A photo lock
   *  takes precedence: its offer is the one shown. */
  aiOff?: AiOff | null;
  /** The day's AI reads are used. The scanner opens on Barcode, which needs
   *  none, and the photo tabs say so in place of the shutter: a photo taken
   *  there was refused after the wait. */
  noReadsLeft?: boolean;
  /** The mode the scanner opens on (default Meal). A locked account, and
   *  one with no reads left, opens on Barcode. */
  initialTab?: ScanMode;
  /** Fired each time the scanner comes on screen. The page's opening
   *  animation holds the screen until this lands. */
  onShown?: () => void;
};

/** The JPEG quality of every photo the scan sends, taken or picked. */
const SCAN_JPEG_QUALITY = 0.85;
/** The longest side of every photo the scan sends, a frame or a picked
 *  one: the size the local copy keeps, so each is well under the server's
 *  image limit. */
const SCAN_PHOTO_MAX_EDGE_PX = MAX_EDGE_PX;

/**
 * A library photo at the size the analysis needs, not the size it was
 * taken. The server refuses an image over five million base64 characters,
 * and a request past the platform's own limit never reaches it: that
 * refusal carries no CORS headers, so the app saw only "Couldn't reach the
 * server". A 48-megapixel JPEG is 11 MB as base64; at 1280 px on the long
 * side it is under 1 MB. Drawing it through a canvas (encodeJpeg) also
 * leaves the file's EXIF, the place it was taken among it, on the phone.
 */
async function libraryPhotoDataUrl(file: File): Promise<string> {
  const { blob } = await encodeJpeg(file, {
    maxEdge: SCAN_PHOTO_MAX_EDGE_PX,
    quality: SCAN_JPEG_QUALITY,
  });
  return blobToDataUrl(blob);
}

/** The frame size asked of the camera. Without a size, an iPhone's camera
 *  answers with 640 × 480: a quarter of the pixels the analysis reads a
 *  plate from and the barcode reader finds a code in. `ideal` is a wish,
 *  never a refusal: a camera without 720p gives its nearest. */
const CAMERA_FRAME = { width: { ideal: 1280 }, height: { ideal: 720 } };

async function startStream(
  videoEl: HTMLVideoElement,
  facingMode: "environment" | "user"
) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode, ...CAMERA_FRAME },
    audio: false,
  });
  videoEl.srcObject = stream;
  await videoEl.play();
  return stream;
}

function stopStream(stream: MediaStream | null) {
  if (!stream) return;
  stream.getTracks().forEach((t) => t.stop());
}

export default function FoodCameraModal({
  open,
  onClose,
  onCaptureBase64,
  onBarcodeDetected,
  loading,
  locked = false,
  failure = null,
  failureDetail = null,
  onScanRetry,
  onRequestTypedInput,
  onDescribeProduct,
  onTypeProductDetails,
  photoLock = null,
  aiOff = null,
  noReadsLeft = false,
  initialTab: askedTab = "food",
  onShown,
}: Props) {
  const initialTab = noReadsLeft ? "barcode" : askedTab;
  const focusTrapRef = useFocusTrap<HTMLDivElement>(open);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /* The frame being analysed. Held so the wait shows the STILL the
     model is actually reading — a live feed that keeps moving under
     an "Analysing…" label invites the user to re-aim a shot that has
     already been taken. */
  const [preview, setPreview] = useState<string | null>(null);
  /* A photo being read when the count reached zero is let finish. */
  const outOfReads = noReadsLeft && !preview;
  /* The photo tabs cannot send a picture: no Pro, AI analysis off, or no
     reads left today. */
  const photoBlocked = Boolean(photoLock || aiOff || outOfReads);
  const reducedMotion = useReducedMotion();
  /* Drop the held frame when the modal closes so a later scan can never
     flash the previous meal. (The component stays mounted across
     open/close — `open` only gates the render.) Adjusted during render
     (React's "adjust state when a prop changes" idiom) rather than in an
     effect. */
  const [previewOpen, setPreviewOpen] = useState(open);
  if (previewOpen !== open) {
    setPreviewOpen(open);
    if (!open) setPreview(null);
  }
  const streamRef = useRef<MediaStream | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const stopZXingRef = useRef<null | (() => void)>(null);
  /* A code whose lookup failed, and when it may be looked up again. The
     reader keeps scanning after a failure, and without this it would read
     the same code straight back and repeat the failed lookup for as long
     as it stayed in view. A product the database does not have is passed
     over until the tab changes or the scanner reopens; a lookup that
     could not reach the database is retried after BARCODE_RETRY_MS. */
  const lastFailedCodeRef = useRef<{ code: string; retryAt: number } | null>(
    null
  );
  /* Read inside the decoder's callback, which outlives renders. */
  const reducedMotionRef = useRef(reducedMotion);
  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  const [tab, setTab] = useState<TabMode>(photoLock ? "barcode" : initialTab);
  // Read by the open-reset below. Refs, so the lock resolving while the
  // scanner is already open (the scan allowance still loading) never
  // re-runs that reset and restarts a live camera.
  const photoLockedRef = useRef(!!photoLock);
  useEffect(() => {
    photoLockedRef.current = !!photoLock;
  }, [photoLock]);
  const initialTabRef = useRef(initialTab);
  useEffect(() => {
    initialTabRef.current = initialTab;
  }, [initialTab]);
  /* The photo mode the person was on before Barcode, where closing
     Apple's scanner takes them back to. */
  const lastPhotoTabRef = useRef<TabMode>(
    initialTab === "barcode" ? "food" : initialTab
  );
  useEffect(() => {
    if (tab !== "barcode") lastPhotoTabRef.current = tab;
  }, [tab]);
  /* Apple's scanner is one sheet over the whole app, and its answer
     belongs to the scanner session that asked for it, not to one run
     of an effect. `nativeScanBusyRef` holds from asking until the code
     is looked up, so nothing asks for a second sheet over the first
     (iOS refuses that, and the ask never answers); `sessionRef` counts
     openings, so an answer that comes back after this scanner closed
     acts on nothing. */
  const nativeScanBusyRef = useRef(false);
  const sessionRef = useRef(0);
  const openRef = useRef(open);
  useLayoutEffect(() => {
    openRef.current = open;
    if (open) sessionRef.current += 1;
  }, [open]);
  const onShownRef = useRef(onShown);
  useEffect(() => {
    onShownRef.current = onShown;
  }, [onShown]);
  useEffect(() => {
    if (open) onShownRef.current?.();
  }, [open]);
  const stageLine = useScanStages(
    loading,
    tab === "label" ? SCAN_STAGES_LABEL : SCAN_STAGES_FOOD
  );
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [barcodeHint, setBarcodeHint] = useState<string>(BARCODE_HINT);
  /* A code was read: the frame's corners turn orange for a beat before
     the lookup covers the screen, so the scan visibly lands. */
  const [barcodeFound, setBarcodeFound] = useState(false);
  /* A mode switch drops what the reader last said, so the Label frame
     never keeps the orange corners of a code found a moment ago and
     Barcode always opens on "Point at a barcode" — including after a
     picked photo that finished decoding while another mode was up.
     Adjusted during render, keyed on the tab, rather than set from the
     reader's effect. */
  const [readerTab, setReaderTab] = useState(tab);
  const [nativeRetryReady, setNativeRetryReady] = useState(false);
  /* Type the number's box is up (the web reader's Barcode mode; Apple's
     screen has its own). The reader pauses under it. */
  const [typingNumber, setTypingNumber] = useState(false);
  if (readerTab !== tab) {
    setReaderTab(tab);
    setBarcodeHint(BARCODE_HINT);
    setBarcodeFound(false);
    setNativeRetryReady(false);
    setTypingNumber(false);
  }
  /* Bumped to restart the live barcode reader after it was stopped for a
     picked photo that turned out to hold no code. */
  const [barcodeRun, setBarcodeRun] = useState(0);
  /* The web reader did not start. The line stops, since nothing is being
     read, and the way to try again stands where the words say it. */
  const [readerFailed, setReaderFailed] = useState(false);
  const [cameraState, setCameraState] = useState<CameraState>("idle");
  /* Native VisionKit live barcode state. Web builds initialize synchronously
     to "fallback" so no extra render or effect runs. Native iOS resolves
     once per modal mount so VisionKit skips getUserMedia and @zxing/browser
     on supported hardware (iOS 16+ Neural Engine). */
  const [nativeLiveState, setNativeLiveState] = useState<
    "unknown" | "supported" | "fallback"
  >(() => (isNativePlatform() ? "unknown" : "fallback"));

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      haptic("light");
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
      setTorchOn(false);
    }
  };

  // Keep onClose stable across renders so effects don't tear down / rebuild
  // the camera stream every time the parent re-renders with a fresh closure.
  // Previously `onClose` lived in the stream effect's deps, which caused the
  // camera to repeatedly stop/start and produced the "press the button 4x"
  // flicker pattern.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Same stability treatment for the barcode handler: FoodAnalyzer
  // passes an inline function (fresh identity every parent render),
  // and with it in the ZXing effect's deps every re-render while on
  // the Barcode tab tore the decoder down and restarted it — including
  // the re-render caused by the lookup's own setBarcodeLoading, which
  // could re-detect the same code mid-lookup and double the request +
  // error toast.
  const onBarcodeDetectedRef = useRef(onBarcodeDetected);
  useEffect(() => {
    onBarcodeDetectedRef.current = onBarcodeDetected;
  }, [onBarcodeDetected]);

  // Device/browser BACK closes the camera instead of leaving the Food tab —
  // the #1 back-trap. See lib/backDismiss.ts.
  useBackDismiss(open, () => onCloseRef.current());

  // a11y: this is a full-screen overlay (not the Dialog/BottomSheet primitive —
  // it's a full-bleed camera surface), and it already focus-traps via
  // focusTrapRef. Add Escape-to-close so keyboard users aren't trapped (#842).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      /* Escape in Type the number's box closes the box, not the camera. */
      if (typingNumber) setTypingNumber(false);
      else onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, typingNumber]);

  // Reset UI state whenever the modal opens. A locked account starts on
  // Barcode, the one scan its tier includes.
  useEffect(() => {
    if (!open) return;
    setTab(photoLockedRef.current ? "barcode" : initialTabRef.current);
    setTypingNumber(false);
    setFacing("environment");
    setTorchSupported(false);
    setTorchOn(false);
    setBusy(false);
    setBarcodeHint(BARCODE_HINT);
    setBarcodeFound(false);
    setNativeRetryReady(false);
    lastFailedCodeRef.current = null;
    setCameraState("idle");
  }, [open]);

  // Probe hardware VisionKit support on native iOS once on first open.
  useEffect(() => {
    if (!open || nativeLiveState !== "unknown" || !isNativePlatform()) return;
    let cancelled = false;
    void isNativeBarcodeScannerSupported().then((supported) => {
      if (!cancelled) setNativeLiveState(supported ? "supported" : "fallback");
    });
    return () => {
      cancelled = true;
    };
  }, [open, nativeLiveState]);

  const pauseWebCameraForNativeBarcode =
    tab === "barcode" && nativeLiveState !== "fallback";

  // Single stream lifecycle — handles open, close, and camera flip.
  //
  // This was previously split into two effects (mount + flip) that both
  // called `startStream` on first open and raced each other, which is the
  // root cause of the shutter flicker and intermittent capture failures.
  // The unified effect runs exactly one `getUserMedia` call per (open, facing)
  // change and uses a `cancelled` flag so late-resolving streams from stale
  // renders get stopped immediately instead of leaking tracks.
  useEffect(() => {
    if (!open || pauseWebCameraForNativeBarcode) return;

    const videoEl = videoRef.current;
    if (!videoEl) return;

    let cancelled = false;

    const run = async () => {
      try {
        // Tear down any prior stream before acquiring a new one.
        stopZXingRef.current?.();
        stopZXingRef.current = null;
        stopStream(streamRef.current);
        streamRef.current = null;
        setTorchSupported(false);
        setTorchOn(false);

        const stream = await startStream(videoEl, facing);
        if (cancelled) {
          stopStream(stream);
          return;
        }
        streamRef.current = stream;
        const videoTrack = stream.getVideoTracks?.()[0];
        const caps = videoTrack?.getCapabilities?.() as
          { torch?: boolean } | undefined;
        setTorchSupported(Boolean(caps?.torch));
        setTorchOn(false);
        setCameraState("granted");
      } catch (e: unknown) {
        logger.error(e);
        if (cancelled) return;
        // Classify the failure so the fallback surface can be honest
        // about what went wrong. `NotAllowedError` covers both
        // explicit user-deny AND OS-level camera-off; we treat them
        // the same because the recovery actions are identical.
        // Everything else (NotFoundError, NotReadableError, security
        // errors) falls into "unavailable" — user can still upload
        // a photo from library or type the meal in manually.
        const name = (e as { name?: string } | null)?.name;
        setCameraState(
          name === "NotAllowedError" || name === "PermissionDeniedError"
            ? "denied"
            : "unavailable"
        );
      }
    };

    void run();

    return () => {
      cancelled = true;
      stopZXingRef.current?.();
      stopZXingRef.current = null;
      stopStream(streamRef.current);
      streamRef.current = null;
      setTorchSupported(false);
      setTorchOn(false);
    };
  }, [open, facing, pauseWebCameraForNativeBarcode]);

  /* The analysis overlay is visually opaque but the camera chrome under
     it stayed focusable and operable — a keyboard/screen-reader user
     could Tab past the failure actions onto invisible controls and
     fire a BLIND capture. `inert` on the under-chrome removes it from
     both the tab order and the a11y tree while the overlay is up; the
     top-bar X deliberately stays live (the escape hatch). Declared above
     the barcode effect so live ZXing scanning pauses while an overlay
     (loading, locked, or failure) is shown. */
  const overlayUp = Boolean(loading || locked || failure);
  const overlayUpRef = useRef(overlayUp);
  useEffect(() => {
    overlayUpRef.current = overlayUp;
  }, [overlayUp]);
  const prevFailureRef = useRef(failure);
  useEffect(() => {
    if (open && failure && failure !== prevFailureRef.current) {
      haptic("error");
    }
    prevFailureRef.current = open ? failure : null;
  }, [open, failure]);

  // Pause live barcode scanning when a failure or Pro-lock overlay is shown,
  // without tearing down an in-flight lookup when `loading` toggles true.
  const barcodeOverlayBlocked = Boolean(failure || locked);

  // barcode scanning
  useEffect(() => {
    if (!open) return;

    // only scan when in barcode tab (the hint and the found beat are
    // reset by the tab switch itself, during render — see `readerTab`)
    if (tab !== "barcode") {
      stopZXingRef.current?.();
      stopZXingRef.current = null;
      // Coming back to Barcode looks every code up afresh.
      lastFailedCodeRef.current = null;
      return;
    }

    if (barcodeOverlayBlocked || cameraState === "denied" || typingNumber) {
      stopZXingRef.current?.();
      stopZXingRef.current = null;
      return;
    }

    // Wait for native hardware support probe on iOS before launching a scanner.
    if (nativeLiveState === "unknown") return;

    /* Cancellation flag mirrors the stream effect above: the web reader's
       async init (dynamic import + decodeFromVideoElement) can resolve
       AFTER this effect's cleanup ran — user left the Barcode tab, or the
       modal closed — and without the flag the late-arriving decoder could
       hijack a photo session with a barcode detection. Apple's scanner
       answers through the session check below instead. */
    let cancelled = false;

    if (nativeLiveState === "supported") {
      /* Apple's scanner is already up, or its code is being looked up
         (this effect ran again meanwhile), or a lookup failed and waits
         for Scan again. The answer is handled below whichever run of this
         effect asked, so a re-run never drops it and never asks for a
         second sheet. */
      if (nativeRetryReady || nativeScanBusyRef.current) return;
      const session = sessionRef.current;
      const stillHere = () => openRef.current && sessionRef.current === session;
      /* Closing Apple's scanner goes back to where the person was: out of
         the scanner when Barcode is all it opened for, else to the photo
         mode they left. This sheet's own barcode screen is never left
         showing, the old one the person sees as a second scanner. */
      const leaveBarcode = () => {
        if (photoLockedRef.current || initialTabRef.current === "barcode") {
          onCloseRef.current();
        } else {
          setTab(lastPhotoTabRef.current);
        }
      };
      const runNative = async () => {
        setBarcodeFound(false);
        /* Apple's screen carries the camera's mode switch, as this sheet's
           tabs do, unless Barcode is all a locked account has. */
        const res = await scanBarcodeNative(
          photoLockedRef.current
            ? {}
            : { modes: MODE_TABS.map(({ key }) => key) }
        );
        if (!stillHere()) return;
        if (res.status === "switch") {
          setTab(res.mode);
          return;
        }
        if (res.status === "scanned") {
          setBarcodeFound(true);
          setBarcodeHint("Found it");
          const lookupFailure = await onBarcodeDetectedRef.current(res.barcode);
          if (!stillHere()) return;
          if (lookupFailure === "unreachable") {
            haptic("error");
            setBarcodeFound(false);
            setBarcodeHint("Couldn’t look up that barcode");
            setNativeRetryReady(true);
          }
          return;
        }
        if (res.status === "denied") {
          setCameraState("denied");
          return;
        }
        if (res.status === "cancelled") {
          leaveBarcode();
          return;
        }
        if (res.status === "unavailable") {
          /* The camera could not be had (in use, restricted, or lost
             mid-scan). The web camera would fail the same way, so the
             person goes back as from Close, told why. */
          toast.error("Couldn’t open the camera. Try again.", {
            id: "native-barcode-unavailable",
          });
          leaveBarcode();
          return;
        }
        /* No Apple scanner in this build of the app (an older install):
           the web reader is the scanner here. */
        setNativeLiveState("fallback");
      };
      nativeScanBusyRef.current = true;
      void runNative()
        .catch((e: unknown) => logger.error(e))
        .finally(() => {
          nativeScanBusyRef.current = false;
          /* Closed during the lookup and opened again before it ended:
             that opening found the scanner busy and asked for nothing,
             so ask now. */
          if (openRef.current && sessionRef.current !== session) {
            setBarcodeRun((n) => n + 1);
          }
        });
      return;
    }

    const startZXing = async () => {
      try {
        const videoEl = videoRef.current;
        if (!videoEl) return;

        // The line moving across the frame says it is scanning.
        setBarcodeFound(false);

        const mod = await import("@zxing/browser");
        const { BrowserMultiFormatReader } = mod as unknown as {
          BrowserMultiFormatReader: new () => {
            decodeFromVideoElement: (
              el: HTMLVideoElement,
              cb: (
                result: { getText?: () => string; text?: string } | null,
                err: unknown
              ) => void
            ) => Promise<{ stop: () => void }>;
          };
        };

        const reader = new BrowserMultiFormatReader();

        const controls = await reader.decodeFromVideoElement(
          videoEl,
          async (
            result: { getText?: () => string; text?: string } | null,
            err: unknown
          ) => {
            // ignore noisy errors
            if (err) void err;
            if (!result || overlayUpRef.current) return;

            const text = String(result.getText?.() ?? result.text ?? "").trim();
            const failed = lastFailedCodeRef.current;
            if (!text || (failed?.code === text && Date.now() < failed.retryAt))
              return;

            // stop after first detection
            try {
              controls.stop();
            } catch {
              // ignore
            }
            stopZXingRef.current = null;
            if (cancelled) return;
            setBarcodeFound(true);
            setBarcodeHint("Found it");
            haptic("success");
            if (!reducedMotionRef.current) {
              await new Promise((r) => setTimeout(r, BARCODE_FOUND_HOLD_MS));
              if (cancelled) return;
            }

            const failure = await onBarcodeDetectedRef.current(text);
            /* A successful lookup closes the scanner, which cancels this
               run. Still here means the lookup failed (the page says why):
               scan on, past the code that just failed. A product the
               database does not have is passed over until the tab changes;
               any other failure is tried again after a pause, so the code
               scans once the connection is back. */
            if (cancelled) return;
            haptic("error");
            lastFailedCodeRef.current = {
              code: text,
              retryAt:
                failure === "not-found"
                  ? Infinity
                  : Date.now() + BARCODE_RETRY_MS,
            };
            setBarcodeHint(BARCODE_HINT);
            setBarcodeRun((n) => n + 1);
          }
        );

        if (cancelled) {
          try {
            controls.stop();
          } catch {
            // ignore
          }
          return;
        }

        setReaderFailed(false);
        stopZXingRef.current = () => {
          try {
            controls.stop();
          } catch {
            // ignore
          }
        };
      } catch (e: unknown) {
        logger.error(e);
        if (!cancelled) {
          setBarcodeHint("Couldn’t start the scanner.");
          setReaderFailed(true);
        }
      }
    };

    void startZXing();

    return () => {
      cancelled = true;
      stopZXingRef.current?.();
      stopZXingRef.current = null;
    };
  }, [
    tab,
    open,
    barcodeRun,
    barcodeOverlayBlocked,
    cameraState,
    nativeLiveState,
    nativeRetryReady,
    typingNumber,
  ]);

  const pickFromLibrary = () => {
    fileInputRef.current?.click();
  };

  /* A number typed in Type the number's box, looked up as a read code is.
     Found, the scanner closes; not found, the page offers Describe it or
     Type details as for a scan; unreachable, the reader scans on. */
  const lookUpTypedNumber = async (code: string) => {
    setTypingNumber(false);
    setBusy(true);
    try {
      const result = await onBarcodeDetectedRef.current(code);
      if (result) haptic("error");
    } catch (err) {
      logger.error(err);
    } finally {
      setBusy(false);
    }
  };

  const onFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setBusy(true);
    try {
      let dataUrl: string;
      try {
        /* A barcode photo is read as it was taken: the reader needs its
           pixels. Any other goes at the size the analysis needs. */
        dataUrl =
          tab === "barcode"
            ? await blobToDataUrl(file)
            : await libraryPhotoDataUrl(file);
      } catch (err) {
        /* A photo that cannot be read or drawn (deleted between pick and
           read, an iOS Files provider error, a format the web view cannot
           decode) says so, and leaves the shutter and the library live. */
        logger.warn("[FoodCameraModal] photo not readable", err);
        toast.error("Couldn’t read that photo. Try another.");
        return;
      }
      if (tab === "barcode") {
        /* Barcode mode reads the code in the picture, on the device.
           Sent for AI food analysis like the other tabs, a picture of
           a barcode would spend a scan and come back "No food
           detected". The live reader stops meanwhile, so it cannot
           fire a second lookup of its own. */
        stopZXingRef.current?.();
        stopZXingRef.current = null;
        const code = await decodeBarcodeFromDataUrl(dataUrl);
        if (code) {
          setBarcodeFound(true);
          setBarcodeHint("Found it");
          haptic("success");
          const result = await onBarcodeDetected(code);
          if (result) haptic("error");
          setBarcodeHint(BARCODE_HINT);
        } else {
          haptic("error");
          setBarcodeHint("No barcode found in that photo");
        }
        // Still open (no code, or its lookup failed): scan live again.
        setBarcodeFound(false);
        setBarcodeRun((n) => n + 1);
        return;
      }
      setPreview(dataUrl);
      await onCaptureBase64(
        stripDataUrlPrefix(dataUrl),
        tab === "label" ? "label" : "food"
      );
    } catch (err) {
      logger.error(err);
    } finally {
      setBusy(false);
    }
  };

  /** The frame on screen as a JPEG, or null when it could not be taken. */
  const captureFrame = (): { dataUrl: string; base64: string } | null => {
    try {
      const videoEl = videoRef.current;
      const canvas = canvasRef.current;
      if (!videoEl || !canvas) return null;

      const w = videoEl.videoWidth || 1280;
      const h = videoEl.videoHeight || 720;

      /* The frame at the size the scan sends: a stream larger than that (a
         4K camera) is drawn down, as a picked photo is. */
      const scale = Math.min(1, SCAN_PHOTO_MAX_EDGE_PX / Math.max(w, h));
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));

      const ctx = canvas.getContext("2d");
      if (!ctx) return null;

      ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);

      const dataUrl = canvas.toDataURL("image/jpeg", SCAN_JPEG_QUALITY);
      return { dataUrl, base64: stripDataUrlPrefix(dataUrl) };
    } catch (e) {
      logger.error(e);
      return null;
    }
  };

  const takePhoto = async () => {
    if (busy || loading) return;

    try {
      setBusy(true);
      /* A frame that cannot be taken says so. The analysis says its own
         failures (onCaptureBase64); this is only the capture. */
      const frame = captureFrame();
      if (!frame) {
        toast.error("Couldn’t take the photo. Try again.");
        return;
      }
      setPreview(frame.dataUrl);
      await onCaptureBase64(frame.base64, tab === "label" ? "label" : "food");
    } catch (e) {
      logger.error(e);
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  /* Shutter also waits for a LIVE stream: in the `idle` state (stream
     starting, or a permission prompt still unanswered) `drawImage` of
     a stream-less video yields a black JPEG that burns a real scan on
     a guaranteed "No food detected". */
  const disableShutter =
    loading || busy || tab === "barcode" || cameraState !== "granted";
  const cameraBlocked =
    cameraState === "denied" || cameraState === "unavailable";
  /* On an iPhone with Apple's scanner, Barcode IS Apple's full-screen
     scanner. This sheet draws only the dark stage it opens over and
     closes back to (with the close button, the lookup's wait and its
     answers): never its own frame, hint, moving line, library or flip
     buttons. Drawn under Apple's, that screen was a second scanner the
     person met whenever Apple's closed. Still deciding ("unknown") counts
     as Apple's, so a supported phone never flashes it either. */
  const nativeBarcode = tab === "barcode" && nativeLiveState !== "fallback";
  /* Nor is the stage itself drawn under Apple's scanner until it has
     something to say: a code with no product (Describe it or Type
     details), a lookup that couldn't connect (Scan again), or the Pro
     lock. Apple's screen has its own close and answers only once it is
     off the screen, so the stage and its X were what it slid away to
     (TestFlight build 33). Unseen, Apple's screen opens over Food and
     closes back to it, and a scanned code's lookup is Food's "Fetching
     nutrition…" line. */
  const stageUnseen = nativeBarcode && !locked && !failure && !nativeRetryReady;

  /* The one instruction above the frame. In Barcode mode it carries the
     reader's state ("Found it", "No barcode found in that photo"). */
  const modeHint =
    tab === "barcode"
      ? barcodeHint
      : photoLock
        ? "Photo scanning is part of Pro"
        : aiOff
          ? "AI analysis is off"
          : outOfReads
            ? "No AI reads left today"
            : tab === "label"
              ? "Fit the nutrition panel in the frame"
              : "Fit the whole plate in the frame";
  const scanLineStyle = {
    background: THEME.semantic.nutrition,
    boxShadow: `0 0 12px 2px ${THEME.semantic.nutrition}`,
  };

  /* Failure copy, resolved per kind AND per mode — "No food detected"
     is the wrong sentence when the user was photographing a nutrition
     label. Sub-lines name the next move; the buttons below make it. */
  const failureCopy = failure
    ? {
        "no-food":
          tab === "label"
            ? {
                title: "Couldn’t read the label",
                sub: "Try a straighter, closer shot of the nutrition panel.",
              }
            : {
                title: "No food detected",
                sub: "Try a clearer shot of the plate, or type it in.",
              },
        error: {
          title: "Couldn’t read this one",
          /* The specific reason when we have one (server rate-limit /
             quota / auth copy, the hook's mapped network lines) —
             "wait a moment" must never render as "try again". */
          sub:
            failureDetail ??
            "Might be the connection. Try again, or type it in.",
        },
        limit: {
          title: "No AI reads left",
          sub: `${failureDetail ?? "You’ve used today’s AI reads."} Typing it in still works.`,
        },
        offline: {
          title: "You’re offline",
          sub: "Scanning needs a connection. Typing it in still works.",
        },
        "barcode-not-found": {
          title: "No match for this barcode",
          sub: "Describe it, or type the details from the pack.",
        },
        /* `failureDetail` is the product's name here. */
        "barcode-no-nutrition": {
          title: "No nutrition for this product",
          sub: `${failureDetail ?? "This product"} is in the food database without its figures. Type them from the pack.`,
        },
      }[failure]
    : null;

  const handleScanRetry = () => {
    haptic("light");
    /* Allow re-scanning the same barcode when the user explicitly taps
       "Scan again" after adjusting light or angle. */
    lastFailedCodeRef.current = null;
    /* Drop the held frame so the surface returns to the live feed
       (or the blocked-branch upload fallback) ready for another go. */
    setPreview(null);
    onScanRetry?.();
  };

  /* The failure action row. Rendered wherever the failure beat shows —
     with or without a held frame — so recovery never depends on which
     branch the user came in through. The buttons follow this surface's
     own chrome idiom (the blocked-branch fallback pair): h-12 ≥ the
     44px floor. The PRIMARY slot goes to the action that can actually
     succeed: normally Retake — but offline
     retaking lands on the same dead end, while typing works fully offline (local NL parser +
     queue-routed write), so Type-it-instead takes the orange. With the
     day's reads used it does too, and Retake gives way to the barcode,
     which needs no read. */
  type FailureActionKey =
    "retake" | "barcode" | "typed" | "describe" | "details" | "rescan";

  const handleFailureAction = (key: FailureActionKey) => {
    if (key === "retake" || key === "rescan") {
      handleScanRetry();
      return;
    }
    if (key === "barcode") {
      handleScanRetry();
      setTab("barcode");
      return;
    }
    haptic("light");
    if (key === "typed") onRequestTypedInput?.();
    else if (key === "describe") onDescribeProduct?.();
    else if (key === "details") onTypeProductDetails?.();
  };

  const failureButtons: Array<{
    key: FailureActionKey;
    icon: React.ReactNode;
    label: string;
  }> = [
    failure === "limit"
      ? {
          key: "barcode",
          icon: <ScanBarcode className="size-4" />,
          label: "Scan a barcode",
        }
      : {
          key: "retake",
          icon: <Camera className="size-4" />,
          label: cameraBlocked ? "Try another photo" : "Retake photo",
        },
    ...(onRequestTypedInput
      ? [
          {
            key: "typed" as const,
            icon: <Keyboard className="size-4" />,
            label: "Type it instead",
          },
        ]
      : []),
  ];
  if (
    (failure === "offline" || failure === "limit") &&
    failureButtons.length > 1
  )
    failureButtons.reverse();
  /* A barcode with no match: F2d's two choices lead, Describe it in the
     primary slot. Most products missing from the database are home or
     shop-made, so a description is the likelier way in. Scan again is
     last, for a code read off the wrong pack. */
  const notFoundButtons: Array<{
    key: FailureActionKey;
    icon: React.ReactNode;
    label: string;
  }> = [
    ...(onDescribeProduct
      ? [
          {
            key: "describe" as const,
            icon: <Keyboard className="size-4" />,
            label: "Describe it",
          },
        ]
      : []),
    ...(onTypeProductDetails
      ? [
          {
            key: "details" as const,
            icon: <PenLine className="size-4" />,
            label: "Type details",
          },
        ]
      : []),
    {
      key: "rescan",
      icon: <ScanBarcode className="size-4" />,
      label: "Scan again",
    },
  ];
  /* The product is known, so it is the pack's figures that are missing:
     typing them leads. */
  if (failure === "barcode-no-nutrition")
    notFoundButtons.sort(
      (a, b) => Number(b.key === "details") - Number(a.key === "details")
    );
  const actionButtons =
    failure === "barcode-not-found" || failure === "barcode-no-nutrition"
      ? notFoundButtons
      : failureButtons;

  const failureActions = (
    <div className="flex w-full max-w-[300px] flex-col gap-2">
      {/* Primary fill is bg-nutrition-fill (#B45309, 5.02:1 under
          white) — the AA step that exists precisely because the
          identity orange (#D9884E, ~2.8:1) keeps leaking under white
          text. The one surface where reading the button IS the way
          out cannot be the one that fails contrast. */}
      {actionButtons.map((b, i) => (
        <Button
          key={b.key}
          variant={i === 0 ? "nutrition" : "ghost"}
          fullWidth
          leftIcon={b.icon}
          onClick={() => handleFailureAction(b.key)}
          className={cn(
            "min-h-12 font-medium focus-visible:ring-white focus-visible:ring-offset-black",
            i !== 0 && "bg-white/10 text-white hover:bg-white/15"
          )}
        >
          {b.label}
        </Button>
      ))}
    </div>
  );

  // Permission denied / camera unavailable — render a fallback surface
  // instead of the camera preview. Gives the user a clear path back to
  // the happy case (upload from library or type the meal manually)
  // rather than silently closing the modal.
  /* Hoisted because the modal has TWO returns — the camera surface and
     the camera-blocked fallback — and the fallback still offers photo-
     library upload. Rendering the overlay only in the main return
     re-created the original looks-frozen bug for exactly the users
     most likely to hit it: anyone who denied camera permission and
     logs meals from the library every time. */
  const analysisOverlay = (
    <>
      {/* Analysis in flight — the scan.
        The modal is `fixed inset-0` and opaque and stays open for the
        whole round-trip (`setCameraOpen(false)` runs only after the
        await), so this IS the wait. Design decisions, in order of
        what they fix:

        - The captured photo is the HERO: near full width, full
          brightness. It is the most delightful asset available in
          this moment — the user's own meal — and the previous
          treatment dimmed it to 70% inside a 260px stamp.
        - The scanner is a thin bright LINE with a gradient trail,
          not a soft band (a 64px smudge reads as an artefact). It
          replaces the spinner outright: one motion on the surface,
          per the one-ambient-loop rule. The mover is a full-height
          layer animating its own transform from -100% to 0%, so the
          line sweeps top → bottom whatever the stage's size.
        - Copy rotates through honest stages and HOLDS on the last.
          It is aria-hidden; the status div carries one stable label
          so screen readers hear "Analysing food" once, not a feed.
        - Reduced motion: corners + photo + static-but-advancing
          copy. No laser. Content change is information, not motion.
        - Barcode lookups (and any wait with no captured frame) fall
          back to the plain spinner row — a scan reticle over
          nothing, or over a STALE previous photo, would be worse
          than dull. */}
      {/* Persistent live regions OUTSIDE the conditional overlay — a
          region inserted together with its label announces nothing on
          most SR/browser pairs (live regions announce mutations after
          the region exists), so the scan wait used to be total silence
          for VoiceOver and the failure verdict a coin flip. These two
          nodes are always mounted while the modal is open; their
          CONTENT changing is the announcement contract that works.
          Two regions rather than one role-swapped node, because a
          role mutation on an existing node has the same registration
          problem. The overlay div itself is now a plain visual
          container: its failure buttons stay in the a11y tree. */}
      <span
        className="sr-only"
        role="status"
        aria-live="polite"
        data-testid="scan-live-status"
      >
        {locked ? "Done" : loading ? "Analysing food" : ""}
      </span>
      <span className="sr-only" role="alert" data-testid="scan-live-alert">
        {failureCopy ? `${failureCopy.title}. ${failureCopy.sub}` : ""}
      </span>
      {/* Centred by its children's margins, not `justify-center`, which at
          large text ran a tall panel off the top, out of a scroll's reach. */}
      {overlayUp && (
        <div className="absolute inset-0 z-20 flex flex-col items-center gap-6 overflow-y-auto [&>:first-child]:mt-auto [&>:last-child]:mb-auto bg-black/85 px-8 pt-[calc(var(--safe-top)+4rem)] pb-[calc(1.5rem+var(--safe-bottom))]">
          {preview && tab !== "barcode" ? (
            <>
              {/* Ambient backdrop — the photo's own colours flood the
                  room behind the frame, so the wait feels lit by the
                  meal instead of parked on a black card. STATIC blur
                  only (the BodyMapGlow recipe: a blurred layer may
                  exist; a filter must never ANIMATE), oversized so the
                  blur's transparent edge stays off-screen, veiled so
                  the hero frame and the white copy keep contrast. */}
              <div
                aria-hidden
                data-testid="scan-backdrop"
                className="absolute inset-0 -z-10"
              >
                <img
                  src={preview}
                  alt=""
                  className="size-full scale-125 object-cover"
                  style={{
                    filter: "blur(52px) brightness(0.72) saturate(1.35)",
                  }}
                />
                {/* Graded veil: lightest around the frame so the ambient
                    glow carries, darkest at the bottom third so the white
                    stage copy keeps its contrast on bright photos. */}
                <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-black/25 to-black/60" />
              </div>
              <m.div
                className="relative mt-auto w-full max-w-[340px] aspect-[4/5]"
                data-testid="scan-frame"
                initial={reducedMotion ? false : { opacity: 0, scale: 1.045 }}
                animate={
                  reducedMotion
                    ? undefined
                    : { opacity: 1, scale: locked ? 0.965 : 1 }
                }
                transition={{ duration: DURATION_BASE, ease: EASE_OUT }}
              >
                {/* Hairline ring + lift shadow seat the card against the
                    ambient backdrop — without them a dark photo's edge
                    dissolves into its own blurred glow. */}
                <img
                  src={preview}
                  alt=""
                  className="absolute inset-0 size-full rounded-3xl object-cover shadow-2xl shadow-black/60 ring-1 ring-white/10"
                />

                {/* Reticle corners, seated just OUTSIDE the photo so
                  they frame it instead of sinking into it. */}
                {/* On failure the corners settle to NEUTRAL — the
                    orange is the "reading" register, and holding it
                    over "No food detected" would say two things at
                    once. Neutral white is camera chrome, not a
                    warning: nothing bad happened, the scan just
                    ended. */}
                {[
                  "-top-1 -left-1 border-t-[3px] border-l-[3px] rounded-tl-[20px]",
                  "-top-1 -right-1 border-t-[3px] border-r-[3px] rounded-tr-[20px]",
                  "-bottom-1 -left-1 border-b-[3px] border-l-[3px] rounded-bl-[20px]",
                  "-bottom-1 -right-1 border-b-[3px] border-r-[3px] rounded-br-[20px]",
                ].map((corner) => (
                  <m.span
                    key={corner}
                    aria-hidden
                    data-testid="scan-corner"
                    className={cn(
                      "absolute size-8",
                      corner,
                      failure && "border-white/40"
                    )}
                    style={
                      failure
                        ? undefined
                        : { borderColor: THEME.semantic.nutrition }
                    }
                    initial={
                      reducedMotion ? false : { opacity: 0, scale: 1.12 }
                    }
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: DURATION_SLOW, ease: EASE_OUT }}
                  />
                ))}

                {/* Laser — BOUNCES (mirror repeat) rather than
                    restarting from the top: the reference scanners all
                    read "still working" with a continuous sweep, and
                    the restart pop read as a glitch. The glow is
                    symmetric about the line so the bounce has no wrong
                    direction, and a faint grid MESH rides in a window
                    around the line — the "being read" region — fading
                    out at its edges via a static mask. One mover, one
                    loop, transform-only throughout. */}
                {!reducedMotion && !locked && !failure && (
                  <div
                    aria-hidden
                    data-testid="scan-laser"
                    className="absolute inset-0 overflow-hidden rounded-3xl"
                  >
                    <m.div
                      className="absolute inset-0 will-change-transform"
                      initial={{ y: "-100%" }}
                      animate={{ y: "0%" }}
                      transition={{
                        duration: 1.5,
                        ease: "easeInOut",
                        repeat: Infinity,
                        repeatType: "mirror",
                      }}
                    >
                      <div
                        className="absolute inset-x-0 -bottom-11 h-[88px] opacity-15"
                        style={{
                          background: `repeating-linear-gradient(0deg, ${THEME.semantic.nutrition} 0 1px, transparent 1px 12px), repeating-linear-gradient(90deg, ${THEME.semantic.nutrition} 0 1px, transparent 1px 12px)`,
                          maskImage:
                            "linear-gradient(to bottom, transparent, black 35%, black 65%, transparent)",
                          WebkitMaskImage:
                            "linear-gradient(to bottom, transparent, black 35%, black 65%, transparent)",
                        }}
                      />
                      <div
                        className="absolute inset-x-0 -bottom-8 h-16 opacity-35"
                        style={{
                          background: `linear-gradient(to bottom, transparent, ${THEME.semantic.nutrition}, transparent)`,
                        }}
                      />
                      <div
                        className="absolute inset-x-0 bottom-0 h-[2.5px] opacity-90"
                        style={{
                          background: THEME.semantic.nutrition,
                          boxShadow: `0 0 12px 2px ${THEME.semantic.nutrition}`,
                        }}
                      />
                    </m.div>
                  </div>
                )}
              </m.div>
              {/* Failure content replaces the stage copy: title + next
                  move + the action row. NOT aria-hidden (unlike the
                  decorative stage feed) — this is the actionable
                  state, announced via the container's role="alert".
                  One-shot motion-safe entrance; reduced motion gets
                  it settled. */}
              {failure && failureCopy ? (
                <m.div
                  data-testid="scan-failure"
                  className="flex w-full flex-col items-center gap-4 text-center"
                  initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: DURATION_BASE, ease: EASE_OUT }}
                >
                  <div className="space-y-1">
                    <p className="text-base font-semibold text-white">
                      {failureCopy.title}
                    </p>
                    <p className="text-sm text-white/75">{failureCopy.sub}</p>
                  </div>
                  {/* On the iPhone, what the scan did and how long it
                      took, for a failure nothing else can inspect. */}
                  <StepDetails
                    failed={failure === "error"}
                    waiting={false}
                    onDark
                  />
                  {failureActions}
                </m.div>
              ) : (
                /* Stage copy. Crossfades between lines (the hard swap
                  every 1.3s read as a glitch next to the smooth laser)
                  using the same keyed-AnimatePresence pattern as the
                  barcode hint, inside a fixed-height row so the swap
                  never shifts the frame above it. On Done the check
                  DRAWS itself — pathLength 0→1, the settle gesture the
                  reference scanners all stage. Reduced motion swaps
                  text instantly and gets the check pre-drawn. */
                <div
                  aria-hidden
                  className="relative flex h-5 items-center justify-center"
                >
                  <AnimatePresence mode="wait" initial={false}>
                    <m.p
                      key={locked ? "scan-done" : stageLine}
                      initial={reducedMotion ? false : { opacity: 0, y: 7 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reducedMotion ? undefined : { opacity: 0, y: -7 }}
                      transition={{ duration: DURATION_FAST, ease: EASE_OUT }}
                      className="text-base font-semibold text-white"
                    >
                      {locked ? (
                        <span
                          className="inline-flex items-center gap-1.5"
                          style={{ color: THEME.semantic.nutrition }}
                        >
                          <svg
                            viewBox="0 0 24 24"
                            className="size-4"
                            fill="none"
                          >
                            <m.path
                              data-testid="scan-check"
                              d="M4.5 12.75 L9.75 18 L19.5 6.75"
                              stroke="currentColor"
                              strokeWidth={3.2}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              initial={
                                reducedMotion ? false : { pathLength: 0 }
                              }
                              animate={{ pathLength: 1 }}
                              transition={{
                                duration: DURATION_SLOW,
                                ease: EASE_OUT,
                              }}
                            />
                          </svg>
                          Done
                        </span>
                      ) : (
                        stageLine
                      )}
                    </m.p>
                  </AnimatePresence>
                </div>
              )}
            </>
          ) : failure && failureCopy ? (
            /* Failure with no held frame (defensive — the photo paths
               always hold one). Recovery must not depend on which
               branch the user came in through. */
            <div
              data-testid="scan-failure"
              className="flex w-full flex-col items-center gap-4 text-center"
            >
              <div className="space-y-1">
                <p className="text-base font-semibold text-white">
                  {failureCopy.title}
                </p>
                <p className="text-sm text-white/75">{failureCopy.sub}</p>
              </div>
              <StepDetails
                failed={failure === "error"}
                waiting={false}
                onDark
              />
              {failureActions}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Spinner size="sm" variant="inverse" label="Fetching nutrition" />
              <p className="text-sm font-medium text-white">
                Fetching nutrition…
              </p>
            </div>
          )}
        </div>
      )}
    </>
  );

  if (cameraBlocked) {
    /* In Barcode mode a picked photo is read on the device, which every
       account may do. In Meal or Label mode it is an AI scan, which a
       locked account, or one with AI analysis off, is not offered. */
    const barcodeUpload = tab === "barcode";
    const deniedCopy =
      cameraState === "denied"
        ? "Camera access was denied. Here, Tropos uses the camera to scan meals, labels and barcodes. A meal or label photo is sent to Google for analysis and kept only on this device, never on our servers. Barcodes are read on the device."
        : barcodeUpload
          ? "No camera available right now. You can still log your meal by uploading a photo of its barcode or typing it in."
          : photoBlocked
            ? "No camera available right now. You can still log your meal by typing it in."
            : "No camera available right now. You can still log your meal by uploading a photo or typing it in.";
    return (
      <div
        ref={focusTrapRef}
        role="dialog"
        aria-modal="true"
        aria-label="Camera unavailable"
        className="fixed inset-0 z-[60] bg-background flex flex-col pt-[var(--safe-top)] pl-[var(--safe-left)] pr-[var(--safe-right)]"
      >
        {/* Same escape-hatch rule as the camera return: the close X
            stays above the z-20 analysis overlay. */}
        <div className="relative z-30 flex items-center justify-between p-4">
          <IconButton
            icon={<X className="size-5" />}
            variant="secondary"
            onClick={onClose}
            className="rounded-full"
            aria-label="Close"
          />
        </div>
        {/* Inert under the overlay for the same reason the camera
            chrome is: this branch's own recovery buttons (Upload a
            photo / Type it instead) sit UNDER the opaque analysis
            surface and would otherwise stay focusable and clickable
            mid-scan — the blocked branch is exactly where library
            upload happens, so this is the branch that hits it. */}
        <div
          className="flex-1 flex flex-col items-center justify-center px-6 text-center space-y-5 -mt-16"
          inert={overlayUp || undefined}
          data-testid="blocked-chrome"
        >
          <div
            className="size-16 rounded-2xl flex items-center justify-center"
            style={{
              background: `${THEME.semantic.nutrition}1F`,
              border: `1px solid ${THEME.semantic.nutrition}40`,
            }}
          >
            <CameraOff
              className="size-7"
              style={{ color: THEME.semantic.nutrition }}
            />
          </div>
          <div className="space-y-2 max-w-[320px]">
            <p className="text-base font-semibold text-foreground">
              {cameraState === "denied"
                ? "Camera access needed"
                : "Camera unavailable"}
            </p>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {deniedCopy}
            </p>
            {/* The app is not a web page: it names Settings (an iPhone's,
                an iPad's running the iPhone app, or later an Android
                phone's), and only the web build names the browser's. */}
            {cameraState === "denied" && (
              <p className="text-xs text-muted-foreground leading-relaxed pt-1">
                {isNativePlatform()
                  ? "To turn it back on, allow the camera for Tropos in Settings."
                  : "To turn it back on, allow the camera for Tropos in your browser’s settings."}
              </p>
            )}
          </div>
          <div className="w-full max-w-[320px] space-y-2 pt-2">
            {/* onFileChange routes by mode: a barcode photo to the reader
                on the device, any other photo to AI analysis. */}
            {(barcodeUpload || !photoBlocked) && (
              <Button
                variant="nutrition"
                fullWidth
                leftIcon={<ImageIcon className="size-4" />}
                onClick={() => {
                  haptic("light");
                  fileInputRef.current?.click();
                }}
                className="min-h-12 font-medium"
              >
                {barcodeUpload
                  ? "Upload a barcode photo"
                  : "Upload a photo instead"}
              </Button>
            )}
            {onRequestTypedInput && (
              <Button
                variant="secondary"
                fullWidth
                leftIcon={<Keyboard className="size-4" />}
                onClick={() => {
                  haptic("light");
                  onRequestTypedInput();
                }}
                className="min-h-12 font-medium"
              >
                Type it instead
              </Button>
            )}
            {/* The reader's answer to a barcode photo, such as "No barcode
                found in that photo". The camera screen shows it above the
                frame; this screen has none. Mounted while in Barcode mode
                so a change of text is announced. */}
            {barcodeUpload && (
              <p role="status" className="text-sm text-muted-foreground">
                {barcodeHint === BARCODE_HINT ? "" : barcodeHint}
              </p>
            )}
          </div>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          aria-label="Upload food photo"
          accept="image/*"
          onChange={onFileChange}
          className="hidden"
        />
        {analysisOverlay}
      </div>
    );
  }

  return (
    <div
      ref={focusTrapRef}
      role="dialog"
      aria-modal="true"
      aria-label="Food camera"
      className={cn(
        "fixed inset-0 z-[60] pl-[var(--safe-left)] pr-[var(--safe-right)]",
        !stageUnseen && "bg-black"
      )}
      style={stageUnseen ? { visibility: "hidden" } : undefined}
    >
      {/* top bar — z-30 rides ABOVE the z-20 analysis overlay: the X
          must stay tappable during a slow scan. Pre-fix it sat at
          z-10 UNDER the overlay, so an iOS user (no hardware back,
          no Escape key) had no way out until the request resolved. */}
      <div className="absolute top-0 left-0 right-0 z-30 flex items-center justify-between p-4 pt-[calc(var(--safe-top)+1rem)]">
        <IconButton
          icon={<X className="size-5" />}
          variant="ghost"
          onClick={onClose}
          className="rounded-full bg-black/50 text-white hover:bg-black/60 hover:text-white focus-visible:ring-white focus-visible:ring-offset-black"
          aria-label="Close"
        />
        {torchSupported &&
          !overlayUp &&
          !nativeBarcode &&
          (tab === "barcode" || tab === "label") && (
            <IconButton
              variant="ghost"
              onClick={() => void toggleTorch()}
              aria-label={
                torchOn ? "Turn flashlight off" : "Turn flashlight on"
              }
              aria-pressed={torchOn}
              icon={
                torchOn ? (
                  <Flashlight className="size-5" />
                ) : (
                  <FlashlightOff className="size-5" />
                )
              }
              className={cn(
                "rounded-full focus-visible:ring-white focus-visible:ring-offset-black",
                torchOn
                  ? "bg-stage-foreground text-stage hover:bg-stage-foreground/90"
                  : "bg-black/50 text-white hover:bg-black/60"
              )}
            />
          )}
      </div>

      {/* Analysis in flight.
          The modal is `fixed inset-0` and opaque, and it stays open
          for the WHOLE round-trip — `setCameraOpen(false)` only runs
          after `await analyzeFood`. FoodAnalyzer's "Analyzing…" row
          renders on the page UNDERNEATH it, so until this existed the
          user watched a live camera feed with dead buttons for several
          seconds: the one signal was that the controls stopped
          responding, which reads as a freeze, not as work in progress.
          The `loading` prop was already being passed here — it was
          only ever used to disable the shutter. */}
      {/* Analysis in flight — the scan treatment.
          The modal is `fixed inset-0` and opaque and stays open for the
          WHOLE round-trip (`setCameraOpen(false)` runs only after the
          await), so this is the entire experience of the wait.

          Shows the captured STILL rather than the live feed: the shot
          is already taken, and a moving picture under "Analysing…"
          invites the user to re-aim it. Reticle corners + a sweep are
          the scanner idiom, in the nutrition orange that is the food
          domain's identity.

          Motion follows the house recipe: the sweep animates TRANSFORM
          only (never a filter or a blur radius — those stutter in
          WKWebView), and it is the ONE ambient loop on this surface.
          Reduced motion gets the settled state — brackets and copy, no
          travel. */}
      {analysisOverlay}

      {/* camera */}
      <video
        ref={videoRef}
        aria-label="Camera preview"
        className="absolute inset-0 size-full object-cover"
        muted
        playsInline
        autoPlay
      />

      {/* Alignment frame, with the mode's one instruction above it.
          Barcode and label modes use a narrow frame with strong darkening
          outside because the crop matters to the reader; Meal uses a
          large square with light darkening, there to help centre the
          plate. Label is taller than it is wide, the shape of a
          nutrition panel.

          The instruction sits above the frame, where the eye already is,
          and there is one of it: small lines under the shutter go unread,
          and Barcode mode needs no second line to say it is scanning (the
          moving line does).

          The bottom padding keeps the column centred in the visible
          viewfinder, clear of the controls.

          None of it under Apple's scanner (`nativeBarcode`). */}
      {!nativeBarcode && (
        <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center gap-3 pb-[196px]">
          {/* Raised above the frame: the frame darkens everything around it
            with a wide shadow, and that shadow would dim this line too. */}
          <div
            className="relative z-10 flex h-8 items-center justify-center"
            aria-live="polite"
            data-testid="scan-hint"
          >
            <AnimatePresence mode="wait" initial={false}>
              <m.p
                key={modeHint}
                initial={reducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reducedMotion ? undefined : { opacity: 0 }}
                transition={
                  reducedMotion
                    ? { duration: 0 }
                    : { duration: DURATION_FAST, ease: EASE_OUT }
                }
                className="whitespace-nowrap rounded-full bg-black/60 px-3.5 py-1.5 text-sm font-medium text-white"
              >
                {modeHint}
              </m.p>
            </AnimatePresence>
          </div>
          {tab === "food" ? (
            <div className="w-[86%] max-w-[420px] aspect-square relative rounded-3xl shadow-[0_0_0_9999px_rgba(0,0,0,0.18)]">
              <div className="absolute top-0 left-0 size-8 border-l-[3px] border-t-[3px] border-white/90 rounded-tl-2xl" />
              <div className="absolute top-0 right-0 size-8 border-r-[3px] border-t-[3px] border-white/90 rounded-tr-2xl" />
              <div className="absolute bottom-0 left-0 size-8 border-l-[3px] border-b-[3px] border-white/90 rounded-bl-2xl" />
              <div className="absolute bottom-0 right-0 size-8 border-r-[3px] border-b-[3px] border-white/90 rounded-br-2xl" />
            </div>
          ) : (
            <div
              data-testid="scan-frame-live"
              data-mode={tab}
              className={cn(
                "relative rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]",
                tab === "label"
                  ? "w-[64%] max-w-[300px] aspect-[3/4]"
                  : "w-[78%] max-w-[360px] aspect-[4/2.3]"
              )}
            >
              {[
                "top-0 left-0 border-l-[3px] border-t-[3px] rounded-tl-xl",
                "top-0 right-0 border-r-[3px] border-t-[3px] rounded-tr-xl",
                "bottom-0 left-0 border-l-[3px] border-b-[3px] rounded-bl-xl",
                "bottom-0 right-0 border-r-[3px] border-b-[3px] rounded-br-xl",
              ].map((corner) => (
                <div
                  key={corner}
                  data-testid="scan-frame-corner"
                  className={cn(
                    "absolute size-6",
                    corner,
                    !barcodeFound && "border-white/85"
                  )}
                  /* A read barcode turns the corners orange for a beat
                   before the lookup covers the screen. */
                  style={
                    barcodeFound
                      ? { borderColor: THEME.semantic.nutrition }
                      : undefined
                  }
                />
              ))}
              {/* Barcode mode has no shutter, so something has to say it is
                looking: a line crossing the frame. It is the live screen's
                one moving thing, and it holds still under reduced motion. */}
              {tab === "barcode" && !barcodeFound && !readerFailed && (
                <div
                  aria-hidden
                  data-testid="barcode-scan-line"
                  className="absolute inset-x-3 inset-y-2 overflow-hidden"
                >
                  {reducedMotion ? (
                    <div
                      className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded-full"
                      style={scanLineStyle}
                    />
                  ) : (
                    <m.div
                      className="absolute inset-0 will-change-transform"
                      initial={{ y: "-50%" }}
                      animate={{ y: "50%" }}
                      transition={{
                        duration: 1.4,
                        ease: "easeInOut",
                        repeat: Infinity,
                        repeatType: "mirror",
                      }}
                    >
                      <div
                        className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded-full"
                        style={scanLineStyle}
                      />
                    </m.div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* A dark band behind the controls, like the Camera app's bottom
          bar. Labels sitting straight on the photo cannot be read over a
          bright plate. There is no photo under Apple's scanner. */}
      {!nativeBarcode && (
        <div
          aria-hidden
          data-testid="camera-scrim"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-black/85 via-black/60 to-transparent"
        />
      )}

      {/* A lookup Apple's scanner fed could not reach the database: the
          one thing this sheet says under it, centred, with the way to
          scan again. Its hint is the reader's live region in this state. */}
      {nativeBarcode && nativeRetryReady && !overlayUp && (
        <div
          data-testid="native-barcode-retry"
          className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-8 text-center"
        >
          <p
            role="status"
            className="rounded-full bg-black/60 px-3.5 py-1.5 text-sm font-medium text-white"
          >
            {barcodeHint}
          </p>
          <Button
            variant="nutrition"
            leftIcon={<ScanBarcode className="size-4" />}
            onClick={() => {
              haptic("light");
              setBarcodeHint(BARCODE_HINT);
              setNativeRetryReady(false);
              setBarcodeRun((n) => n + 1);
            }}
          >
            Scan again
          </Button>
        </div>
      )}

      {/* bottom — inert while the overlay is up (see `overlayUp`). */}
      <div
        className="absolute bottom-0 left-0 right-0 p-4 pb-[calc(1.5rem+var(--safe-bottom))]"
        inert={overlayUp || undefined}
        data-testid="camera-chrome"
      >
        <div className="mx-auto max-w-[520px] space-y-4">
          {/* Mode tabs. The selected mode is a near-white chip with dark
              text; it was white on the scan coral, 2.8:1, below the 4.5:1
              that text this size needs. Coral stays on the shutter ring.
              44px tall, the touch-target floor. Under Apple's scanner a
              locked account has no other mode to go to, so none show:
              only Pro's offer would, on two locked tabs. */}
          {!(nativeBarcode && photoLock) && (
            <div
              role="group"
              aria-label="Scan mode"
              className="mx-auto flex w-fit gap-1 rounded-full bg-white/10 p-1"
            >
              {MODE_TABS.map(({ key, label }) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={tab === key}
                  onClick={() => {
                    haptic("select");
                    setTab(key);
                  }}
                  className={cn(
                    "inline-flex min-h-11 min-w-[84px] items-center justify-center gap-1 rounded-full px-4 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black",
                    tab === key
                      ? "bg-stage-foreground font-semibold text-stage"
                      : "font-medium text-white/85 hover:text-white"
                  )}
                >
                  {photoLock && key !== "barcode" && (
                    <Lock className="size-3" aria-hidden="true" />
                  )}
                  {label}
                </button>
              ))}
            </div>
          )}

          {/* capture row — library · shutter · flip-camera (symmetrical).
              On a photo tab of a locked account the row is the offer
              instead, at the shutter's height so the tabs above never
              move when switching. Under Apple's scanner there is no row:
              its own screen is the camera. */}
          {nativeBarcode ? null : photoLock && tab !== "barcode" ? (
            <div className="h-[72px] flex items-center justify-center gap-2">
              <Button
                variant="secondary"
                className="bg-stage-raised text-stage-foreground border border-white/15 hover:bg-white/15 hover:text-stage-foreground"
                onClick={() => {
                  haptic("light");
                  setTab("barcode");
                }}
              >
                Scan a barcode
              </Button>
              <ScanProButton onUpgrade={photoLock.onUpgrade} />
            </div>
          ) : aiOff && tab !== "barcode" ? (
            /* AI analysis is off: no shutter and no library, since either
               would send a photo. "Turn on" asks the question the first
               scan asks; the hint above the frame says why. */
            <div className="h-[72px] flex items-center justify-center gap-2">
              <Button
                variant="secondary"
                className="bg-stage-raised text-stage-foreground border border-white/15 hover:bg-white/15 hover:text-stage-foreground"
                onClick={() => {
                  haptic("light");
                  setTab("barcode");
                }}
              >
                Scan a barcode
              </Button>
              {/* The full name for a screen reader, which meets this
                  button without the hint beside it; the visible words
                  start it, so voice control still finds it. */}
              <Button
                variant="primary"
                className="bg-stage-foreground text-stage hover:bg-stage-foreground/90"
                aria-label="Turn on AI analysis"
                onClick={() => {
                  haptic("light");
                  aiOff.onTurnOn();
                }}
              >
                Turn on
              </Button>
            </div>
          ) : outOfReads && tab !== "barcode" ? (
            /* No reads left: the two ways to log that need none. */
            <div className="h-[72px] flex items-center justify-center gap-2">
              <Button
                variant="primary"
                className="bg-stage-foreground text-stage hover:bg-stage-foreground/90"
                onClick={() => {
                  haptic("light");
                  setTab("barcode");
                }}
              >
                Scan a barcode
              </Button>
              {onRequestTypedInput && (
                <Button
                  variant="secondary"
                  className="bg-stage-raised text-stage-foreground border border-white/15 hover:bg-white/15 hover:text-stage-foreground"
                  onClick={() => {
                    haptic("light");
                    onRequestTypedInput();
                  }}
                >
                  Type it instead
                </Button>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between">
              {/* Photo library — haptics like every other control on this
                surface. On Meal and Label a picked photo goes to AI
                analysis; in Barcode mode it is read on the device, which
                is why a locked account gets it there too. */}
              <IconButton
                size="lg"
                variant="ghost"
                onClick={() => {
                  haptic("light");
                  pickFromLibrary();
                }}
                icon={<ImageIcon className="size-5" />}
                className="rounded-full bg-black/50 text-white hover:bg-black/60 hover:text-white focus-visible:ring-white focus-visible:ring-offset-black"
                aria-label="Photo library"
                disabled={loading || busy}
              />

              {/* Shutter — only rendered in modes that actually capture
                (Meal, Label). Barcode mode reads codes by itself, so
                showing a disabled "shutter" + helper copy explaining
                that it doesn't work was confusing UX — users would
                tap and nothing would happen. We render an empty
                placeholder of the same footprint instead so the
                library + flip-camera buttons stay anchored at the
                edges and the layout doesn't shift when switching
                modes. */}
              {tab !== "barcode" ? (
                <button
                  type="button"
                  onClick={() => {
                    haptic("medium");
                    takePhoto();
                  }}
                  disabled={disableShutter}
                  className={cn(
                    "size-[72px] rounded-full border-[5px] flex items-center justify-center transition-transform active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black",
                    disableShutter && "opacity-50"
                  )}
                  style={{ borderColor: THEME.food.scan }}
                  aria-label="Capture"
                >
                  {/* eslint-disable-next-line no-restricted-syntax -- camera shutter is white in every theme (universal camera idiom on the always-black camera chrome) */}
                  <div className="size-[60px] rounded-full bg-white" />
                </button>
              ) : (
                /* Barcode reads by itself, so the shutter's place holds
                   Type the number: the way in for a code the camera cannot
                   read (MyFitnessPal, Yazio and MacroFactor offer it on
                   their scanners too). Where its words would crowd the
                   buttons beside it (large text on a narrow phone) it is
                   the keyboard alone, as MacroFactor's is, and keeps its
                   name for a screen reader. */
                <div className="@container flex min-h-[72px] min-w-0 flex-1 flex-wrap items-center justify-center gap-2 px-2">
                  {readerFailed && (
                    <Button
                      variant="primary"
                      className="whitespace-nowrap rounded-full bg-stage-foreground text-stage hover:bg-stage-foreground/90"
                      onClick={() => {
                        haptic("light");
                        setReaderFailed(false);
                        setBarcodeHint(BARCODE_HINT);
                        setBarcodeRun((n) => n + 1);
                      }}
                    >
                      Try again
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    leftIcon={<Keyboard className="size-4 shrink-0" />}
                    onClick={() => {
                      haptic("light");
                      setTypingNumber(true);
                    }}
                    disabled={loading || busy}
                    className="min-h-11 min-w-11 whitespace-nowrap rounded-full bg-white/15 px-4 text-white hover:bg-white/20 hover:text-white focus-visible:ring-white focus-visible:ring-offset-black @max-[10.5em]:size-[44px] @max-[10.5em]:min-h-[44px] @max-[10.5em]:min-w-[44px] @max-[10.5em]:gap-0 @max-[10.5em]:px-0"
                  >
                    <span className="@max-[10.5em]:sr-only">
                      Type the number
                    </span>
                  </Button>
                </div>
              )}

              {/* Flip camera — balances the library icon on the left */}
              <IconButton
                size="lg"
                variant="ghost"
                onClick={() => {
                  haptic("light");
                  setFacing((p) =>
                    p === "environment" ? "user" : "environment"
                  );
                }}
                icon={<SwitchCamera className="size-5" />}
                className="rounded-full bg-black/50 text-white hover:bg-black/60 hover:text-white focus-visible:ring-white focus-visible:ring-offset-black"
                aria-label="Flip camera"
              />
            </div>
          )}
        </div>
      </div>

      {typingNumber && tab === "barcode" && !overlayUp && (
        <BarcodeNumberEntry
          onLookUp={(code) => void lookUpTypedNumber(code)}
          onCancel={() => setTypingNumber(false)}
        />
      )}

      {/* hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        aria-label="Upload food photo"
        accept="image/*"
        className="hidden"
        onChange={onFileChange}
      />

      <canvas ref={canvasRef} className="hidden" />
    </div>
  );
}
