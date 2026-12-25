import { useCallback, useEffect, useRef } from "react";
import { haptic } from "@/lib/haptic";
import { logger } from "@/lib/logger";
import { speakAsPhone } from "@/lib/phoneVoice";
import { unlockSpeech } from "@/lib/speechUnlock";
import {
  coachBusySeconds,
  loadCoach,
  loadCoachedRuns,
  playCue,
} from "@/lib/coachPlayer";
import type { CoachVoice } from "@/lib/coachVoice";
import {
  lineReached,
  nextCoachedLine,
  type CoachedRun,
} from "@/lib/coachedRun";
import {
  splitCue,
  spokenGhostGap,
  ghostMarkCue,
  timeCue,
  paceAlertCue,
  PACE_RESOLVED_CUE,
  halfwayCue,
  finalStretchCue,
  easyCeilingCue,
} from "@/lib/runCueCopy";
import { paceMinSec } from "@/lib/runLabels";
import { EASY_CEILING_MARGIN_S } from "@/lib/runSegments";
import {
  EASY_HR_DIP_HOLD_S,
  EASY_HR_MARGIN_BPM,
  EASY_HR_SUSTAIN_S,
} from "@/lib/hrZones";
import { lapMetresFor, finalStretchM } from "@/lib/distanceUnits";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import {
  markTroposRunAudioMissing,
  troposRunAudio,
} from "@/lib/troposRunAudioPlugin";

type CueFrequency = "every_500m" | "every_km" | "every_5min" | "off";

/** Pace-alert nag budget: per off-pace stretch, spoken alerts are spaced
 *  30s → 60s → 120s and hard-capped at three; resolution needs the pace
 *  back in band and HELD there this long. */
const ALERT_SPACINGS = [30, 60, 120];
const MAX_ALERTS_PER_STRETCH = 3;
const RESOLVE_HOLD_SECONDS = 15;

/** A guided run gives way to every other cue: it is quiet this long after
 *  one, and when the next split is this near. A line takes about six. */
const GUIDE_AFTER_CUE_S = 8;
const GUIDE_BEFORE_SPLIT_S = 10;

export interface AudioCueConfig {
  paceAlerts: boolean;
  /** The phone's own voice only: a coach speaks at the pace it was recorded. */
  voiceRate: number;
  /** Who speaks: a recorded coach, or the phone's own voice. */
  voice: CoachVoice;
  /** Starting offset for the alerts' two-line pools, so two runs do not
   *  always open with the same one. Within a run they take turns. */
  variantSeed: number;
  /** The run has a guided run's script (`coachedRun.ts`), so its recordings
   *  are fetched too. */
  coached: boolean;
}

const DEFAULT_CUE_CONFIG: AudioCueConfig = {
  paceAlerts: true,
  voiceRate: 0.9,
  voice: "phone",
  variantSeed: 0,
  coached: false,
};

/* The local `formatPaceSeconds` here was a FOURTH copy of the M:SS logic,
   hardcoded per-kilometre. Its doc said it existed so "the spoken pace reads
   the same as the on-screen one" — which is now an argument for using the
   same function the screen uses, not a private twin of it. `paceMinSec`
   keeps the `--:--` behaviour for an unmeasurable split. */

export function useAudioCues(
  enabled: boolean,
  frequency: CueFrequency,
  config?: Partial<AudioCueConfig>
) {
  const unit = useDistanceUnit();
  const lastDistanceCue = useRef(0);
  const lastGhostKmCue = useRef(0);
  const lastTimeCue = useRef(0);
  // The ghost is named once, the first time its gap is spoken.
  const ghostNamed = useRef(false);
  // Cumulative distance + elapsed at the last announced marker, so each
  // split's pace is measured over that split rather than the whole run.
  const lastMarkDistance = useRef(0);
  const lastMarkElapsed = useRef(0);
  const primed = useRef(false);
  // Turns the alerts' pools in runCueCopy (deterministic, no Math.random).
  // Starts at the caller's per-run seed; null = not yet initialised.
  const cueVariant = useRef<number | null>(null);
  // Chrome lists no voices until it is first asked, and answers a moment
  // later: asked here, they are there by the first cue.
  useEffect(() => {
    if ("speechSynthesis" in window) speechSynthesis.getVoices();
  }, []);
  const halfwayAnnounced = useRef(false);
  const final500Announced = useRef(false);
  const paceAlertCooldown = useRef(0);

  const cueConfig = { ...DEFAULT_CUE_CONFIG, ...config };
  if (cueVariant.current === null) cueVariant.current = cueConfig.variantSeed;
  /** Post-init accessor so the checks below never re-widen to null.
   *  Ref-only, so the stable identity is honest. */
  const bumpVariant = useCallback((): number => {
    cueVariant.current = (cueVariant.current ?? 0) + 1;
    return cueVariant.current;
  }, []);

  /* The coach's file is fetched as the screen opens, so it is there by the
     first cue. */
  const { voice, coached } = cueConfig;
  useEffect(() => {
    if (!enabled || voice === "phone") return;
    void loadCoach(voice);
    if (coached) void loadCoachedRuns(voice);
  }, [enabled, voice, coached]);

  const prime = useCallback(() => {
    if (primed.current) return;
    const native = troposRunAudio();
    if (native) {
      primed.current = true;
      void native.prime().catch(() => {
        markTroposRunAudioMissing();
        unlockSpeech();
      });
      return;
    }
    primed.current = unlockSpeech();
  }, []);

  const { voiceRate } = cueConfig;
  /* One line at a time, in the order they were asked for: a line is handed
     over only once the one before it has been, so a line the coach never
     recorded, said by the phone, keeps its place. */
  const lastLine = useRef<Promise<void>>(Promise.resolve());
  const say = useCallback(
    (text: string, options?: { interrupt?: boolean }) => {
      if (!enabled) return;
      if (voice === "phone") {
        speakAsPhone(text, { ...options, rate: voiceRate });
        return;
      }
      lastLine.current = lastLine.current
        .then(async () => {
          if ((await playCue(voice, text, options)) > 0) return;
          // The web's two voices do not share a queue; the iPhone's do.
          const wait = coachBusySeconds();
          if (wait > 0) await new Promise((r) => setTimeout(r, wait * 1000));
          speakAsPhone(text, { ...options, rate: voiceRate });
        })
        // One line that fails must not hold back every line after it.
        .catch((err) => logger.warn("[cues] line not said", err));
    },
    [enabled, voice, voiceRate]
  );

  /* Every cue but a guided run's is said through here, so the guided run
     knows when the app last spoke. */
  const lastCueAt = useRef(0);
  const speak = useCallback(
    (text: string, options?: { interrupt?: boolean }) => {
      lastCueAt.current = Date.now();
      say(text, options);
    },
    [say]
  );

  /** Which past run the ghost is, the first time only. */
  const nameGhost = useCallback((choice: "best" | "last") => {
    if (ghostNamed.current) return null;
    ghostNamed.current = true;
    return choice;
  }, []);

  const checkDistanceCue = useCallback(
    (
      distance: number,
      elapsed: number,
      ghost?: { gapSec: number; choice: "best" | "last" } | null
    ) => {
      if (!enabled || frequency === "off" || frequency === "every_5min") return;
      /* One lap of the LISTENER's unit — a mile runner set to "every km"
          means every mile, and the cue counts the markers it triggered on.
          The stored enum is unit-neutral: it says whole-unit or half-unit,
          not which unit. */
      const lap = lapMetresFor(unit);
      const threshold = frequency === "every_500m" ? lap / 2 : lap;
      const currentMark = Math.floor(distance / threshold);
      if (currentMark <= lastDistanceCue.current || currentMark === 0) return;

      lastDistanceCue.current = currentMark;

      /* The pace for THIS split, measured between the previous marker and
         this one — not the whole-run average.

         The cue used to be handed `calculatePace(gps.distance, elapsed)`,
         which is cumulative, and then announced it as that kilometre's.

         gps.ts already carries this lesson for the pace ALERT — "the
         whole-run average is dragged permanently slow by a warm-up… lags
         badly mid-run" — and `rollingPaceSeconds` was added to fix it
         there. The split cue was left on the average. */
      const segMeters = distance - lastMarkDistance.current;
      const segSeconds = elapsed - lastMarkElapsed.current;
      // Stays SECONDS PER KILOMETRE — the storage convention every pace
      // comparison here is against; `paceMinSec` converts at the moment of
      // speaking.
      const currentPaceSec =
        segMeters > 0 && segSeconds > 0 ? segSeconds / (segMeters / 1000) : 0;
      lastMarkDistance.current = distance;
      lastMarkElapsed.current = elapsed;

      /* Crisp double-tap signature for split milestone. */
      haptic("split");

      const count =
        frequency === "every_500m" ? currentMark * 0.5 : currentMark;
      const line = splitCue(count, unit, paceMinSec(currentPaceSec, unit));
      // Run32 step 2: announce the ghost gap at every whole kilometre (or mile),
      // folded into the split cue so two utterances never collide.
      if (ghost && Number.isInteger(count)) {
        lastGhostKmCue.current = Math.max(lastGhostKmCue.current, count);
        speak(
          `${line} ${spokenGhostGap(ghost.gapSec, nameGhost(ghost.choice))}`
        );
      } else {
        speak(line);
      }
    },
    [enabled, frequency, speak, unit, nameGhost]
  );

  /**
   * Run32 step 2: when a runner races a ghost while their split frequency is
   * time-based (`every_5min`), still announce the ghost gap at each whole
   * kilometre (or mile). When `every_km` or `every_500m` is active,
   * `checkDistanceCue` speaks it inline with the split cue instead.
   */
  const checkGhostKmCue = useCallback(
    (
      distance: number,
      ghost?: { gapSec: number; choice: "best" | "last" } | null
    ) => {
      if (!enabled || !ghost || frequency !== "every_5min") return;
      const lap = lapMetresFor(unit);
      const kmMark = Math.floor(distance / lap);
      if (kmMark <= lastGhostKmCue.current || kmMark === 0) return;
      lastGhostKmCue.current = kmMark;
      speak(ghostMarkCue(kmMark, unit, ghost.gapSec, nameGhost(ghost.choice)));
    },
    [enabled, frequency, speak, unit, nameGhost]
  );

  const checkTimeCue = useCallback(
    (elapsed: number, distance: number) => {
      if (!enabled || frequency !== "every_5min") return;
      const currentMark = Math.floor(elapsed / 300);
      if (currentMark > lastTimeCue.current && currentMark > 0) {
        lastTimeCue.current = currentMark;
        haptic("split");
        speak(timeCue(currentMark * 5, distance, unit));
      }
    },
    [enabled, frequency, speak, unit]
  );

  /**
   * A guided run's next line, when the run's clock reaches it and the app has
   * nothing of its own to say. Asked after the cues above on each tick, so a
   * split due in the same second goes first.
   */
  const coachedPassed = useRef<number | null>(null);
  const checkCoachedRun = useCallback(
    (run: CoachedRun, elapsed: number, distance: number) => {
      if (!enabled) return;
      coachedPassed.current ??= lineReached(run, elapsed);
      const untilSplit = () => {
        if (frequency === "off") return Infinity;
        if (frequency === "every_5min") return 300 - (elapsed % 300);
        if (distance <= 0 || elapsed <= 0) return Infinity;
        const mark = lapMetresFor(unit) / (frequency === "every_500m" ? 2 : 1);
        return ((mark - (distance % mark)) * elapsed) / distance;
      };
      const quiet =
        Date.now() - lastCueAt.current >= GUIDE_AFTER_CUE_S * 1000 &&
        untilSplit() > GUIDE_BEFORE_SPLIT_S;
      const next = nextCoachedLine(run, elapsed, coachedPassed.current, quiet);
      coachedPassed.current = next.passed;
      if (next.say) say(next.say);
    },
    [enabled, frequency, say, unit]
  );

  /**
   * Pace zone alert — with a nag budget.
   *
   * The old shape was a metronome: a fixed 30-second cooldown for as long
   * as the deviation held, so a runner 20s/km off on a 40-minute tempo
   * heard the alert dozens of times — six phrasings cycling forever is
   * still the same sentence over and over, and no reference app does it
   * (Garmin beeps, Runna alerts sparingly, NRC doesn't target-nag at all).
   *
   * Now, per off-pace STRETCH (one continuous run of same-direction
   * deviation): at most three spoken alerts, at 30s, then 60s, then 120s
   * spacing — after which the app stays quiet and lets the split cues
   * carry the numbers. A direction flip starts a new stretch. And when
   * the pace comes back inside the band and HOLDS there (15s — one good
   * GPS sample must not count), one positive close-out is spoken, so
   * recovering is audibly different from being given up on.
   */
  const alertStreak = useRef(0);
  const alertDirection = useRef<"behind" | "ahead" | null>(null);
  const withinBandSince = useRef<number | null>(null);

  /**
   * Run24 (12), deep dive D17: on an easy or a long run, a runner with a
   * confirmed benchmark who goes faster than easy hears so, spaced and
   * capped like the pace alert, in one direction only. Back at easy and
   * holding there ends the stretch quietly.
   */
  const easyStreak = useRef(0);
  const easyCooldown = useRef(0);
  const easySince = useRef<number | null>(null);

  const checkEasyCeiling = useCallback(
    (
      currentPaceSeconds: number,
      easyFastEdgeSeconds: number,
      elapsed: number
    ) => {
      if (!enabled || !cueConfig.paceAlerts || !easyFastEdgeSeconds) return;
      if (currentPaceSeconds >= easyFastEdgeSeconds - EASY_CEILING_MARGIN_S) {
        if (easyStreak.current === 0) return;
        if (easySince.current === null) {
          easySince.current = elapsed;
          return;
        }
        if (elapsed - easySince.current >= RESOLVE_HOLD_SECONDS) {
          easyStreak.current = 0;
          easySince.current = null;
        }
        return;
      }
      easySince.current = null;
      if (easyStreak.current >= MAX_ALERTS_PER_STRETCH) return;
      const spacing =
        ALERT_SPACINGS[Math.min(easyStreak.current, ALERT_SPACINGS.length - 1)];
      if (elapsed - easyCooldown.current <= spacing) return;
      easyCooldown.current = elapsed;
      easyStreak.current += 1;
      speak(easyCeilingCue(bumpVariant()));
    },
    [enabled, cueConfig.paceAlerts, speak, bumpVariant]
  );

  /**
   * Run24 (12) with live heart rate (deep dive D17): the same calm cue when
   * heart rate stays over the easy ceiling (`easyHeartRateCeiling`), by more
   * than the margin, for a minute. A dip back under that does not hold for 15 seconds keeps the
   * minute running; one that holds ends the stretch quietly, as at easy
   * pace. It shares the pace cue's stretch, spacing and cap, so a run that
   * moves between heart rate and pace hears no more than either alone. A
   * gap in readings (none for 20 seconds) restarts the minute: a reading
   * cannot stand in for the time it was missing.
   */
  const hrOverSince = useRef<number | null>(null);
  const hrLastAt = useRef<number | null>(null);

  const checkEasyHeartRate = useCallback(
    (bpm: number, ceilingBpm: number, elapsed: number) => {
      if (!enabled || !cueConfig.paceAlerts || !ceilingBpm) return;
      if (hrLastAt.current !== null && elapsed - hrLastAt.current > 20) {
        hrOverSince.current = null;
        easySince.current = null;
      }
      hrLastAt.current = elapsed;
      if (bpm <= ceilingBpm + EASY_HR_MARGIN_BPM) {
        if (hrOverSince.current === null && easyStreak.current === 0) return;
        if (easySince.current === null) {
          easySince.current = elapsed;
          return;
        }
        if (elapsed - easySince.current >= EASY_HR_DIP_HOLD_S) {
          hrOverSince.current = null;
          easyStreak.current = 0;
          easySince.current = null;
        }
        return;
      }
      easySince.current = null;
      if (hrOverSince.current === null) hrOverSince.current = elapsed;
      if (elapsed - hrOverSince.current < EASY_HR_SUSTAIN_S) return;
      if (easyStreak.current >= MAX_ALERTS_PER_STRETCH) return;
      const spacing =
        ALERT_SPACINGS[Math.min(easyStreak.current, ALERT_SPACINGS.length - 1)];
      if (easyStreak.current > 0 && elapsed - easyCooldown.current <= spacing)
        return;
      easyCooldown.current = elapsed;
      easyStreak.current += 1;
      speak(easyCeilingCue(bumpVariant()));
    },
    [enabled, cueConfig.paceAlerts, speak, bumpVariant]
  );

  const checkPaceAlert = useCallback(
    (
      currentPaceSeconds: number,
      targetPaceSeconds: number,
      elapsed: number
    ) => {
      if (!enabled || !cueConfig.paceAlerts || !targetPaceSeconds) return;
      const deviation = currentPaceSeconds - targetPaceSeconds;

      if (Math.abs(deviation) <= 15) {
        // In band. Only interesting if an off-pace stretch was live.
        if (alertStreak.current === 0) return;
        if (withinBandSince.current === null) {
          withinBandSince.current = elapsed;
          return;
        }
        if (elapsed - withinBandSince.current >= RESOLVE_HOLD_SECONDS) {
          speak(PACE_RESOLVED_CUE);
          alertStreak.current = 0;
          alertDirection.current = null;
          withinBandSince.current = null;
        }
        return;
      }

      // Off pace. A dip back into the band that didn't hold long enough
      // to resolve does not restart the stretch.
      withinBandSince.current = null;
      const direction = deviation > 0 ? "behind" : "ahead";
      if (direction !== alertDirection.current) {
        alertDirection.current = direction;
        alertStreak.current = 0;
      }
      if (alertStreak.current >= MAX_ALERTS_PER_STRETCH) return;
      const spacing =
        ALERT_SPACINGS[
          Math.min(alertStreak.current, ALERT_SPACINGS.length - 1)
        ];
      if (elapsed - paceAlertCooldown.current <= spacing) return;

      paceAlertCooldown.current = elapsed;
      alertStreak.current += 1;
      speak(paceAlertCue(direction, bumpVariant()));
    },
    [enabled, cueConfig.paceAlerts, speak, bumpVariant]
  );

  /** Halfway announcement for distance targets. `racing` is a run against a
   *  ghost: that, or an easy run being told to slow down, is judging the
   *  pace already, so the line adds nothing on it. */
  const checkHalfway = useCallback(
    (distance: number, targetDistance: number, racing = false) => {
      if (!enabled || halfwayAnnounced.current || !targetDistance) return;
      if (distance >= targetDistance / 2) {
        halfwayAnnounced.current = true;
        speak(halfwayCue(racing || easyStreak.current > 0));
      }
    },
    [enabled, speak]
  );

  /** Final 500m announcement */
  const checkFinal500 = useCallback(
    (distance: number, targetDistance: number) => {
      if (!enabled || final500Announced.current || !targetDistance) return;
      const stretch = finalStretchM(unit);
      if (distance >= targetDistance - stretch && distance < targetDistance) {
        final500Announced.current = true;
        speak(finalStretchCue(unit));
      }
    },
    [enabled, speak, unit]
  );

  /* `announcePB` (and its `pbCue` copy) lived here with ZERO callers and
     no data source to have fed one: `prTracking.ts` is lifting-only (rep
     buckets, 1RM), and `calculatePaceTrend` judges a COMPLETED run's
     average against ≥8 comparable finished runs — there is no
     per-distance best-effort table an in-progress split could be compared
     against. Deleted 2026-08-12 rather than annotated, per the rule in
     `mirrorCrossTestGate`: anything genuinely orphaned should be deleted.

     Not a seam someone left, either. PB recognition IS on the roadmap —
     as a POST-run visual (`program-run-mockups-v7.html`'s gold "PB" pill)
     — and the plan file's P2d declined personal-best comparison outright
     as "easily demoralising" for users returning from injury. A mid-run
     audio announcement is on no roadmap; git history holds the copy if
     that ever changes. */

  const reset = useCallback(() => {
    lastDistanceCue.current = 0;
    lastGhostKmCue.current = 0;
    lastTimeCue.current = 0;
    ghostNamed.current = false;
    lastMarkDistance.current = 0;
    lastMarkElapsed.current = 0;
    halfwayAnnounced.current = false;
    final500Announced.current = false;
    paceAlertCooldown.current = 0;
    alertStreak.current = 0;
    alertDirection.current = null;
    withinBandSince.current = null;
    easyStreak.current = 0;
    easyCooldown.current = 0;
    easySince.current = null;
    hrOverSince.current = null;
    hrLastAt.current = null;
    cueVariant.current = cueConfig.variantSeed;
    coachedPassed.current = null;
    void troposRunAudio()
      ?.stop()
      .catch(() => {});
  }, [cueConfig.variantSeed]);

  return {
    prime,
    speak,
    checkDistanceCue,
    checkGhostKmCue,
    checkTimeCue,
    checkCoachedRun,
    checkPaceAlert,
    checkEasyCeiling,
    checkEasyHeartRate,
    checkHalfway,
    checkFinal500,
    reset,
  };
}
