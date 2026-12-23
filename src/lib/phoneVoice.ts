/**
 * Says a line in the phone's own voice: on the iPhone through the native run
 * audio plugin, which keeps talking with the screen locked, and on the web
 * (or a build without the plugin) through Web Speech.
 */
import { pickCoachVoice } from "./speechVoice";
import {
  markTroposRunAudioMissing,
  troposRunAudio,
} from "./troposRunAudioPlugin";

/** The pace the phone's voice speaks at unless a run set its own. */
export const PHONE_VOICE_RATE = 0.9;

interface PhoneVoiceOptions {
  rate?: number;
  /** Cut off what is being said. Otherwise a line waits its turn, so a split
   *  and a halfway in the same second are both heard whole. */
  interrupt?: boolean;
}

function speakOnWeb(text: string, options: PhoneVoiceOptions): void {
  if (!("speechSynthesis" in window)) return;
  if (options.interrupt) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = options.rate ?? PHONE_VOICE_RATE;
  u.pitch = 1;
  u.volume = 1;
  u.lang = "en-GB";
  // The best voice this device has (speechVoice.ts). Chrome lists none until
  // `voiceschanged`, so it is asked for each line rather than kept.
  const preferred = pickCoachVoice(speechSynthesis.getVoices());
  if (preferred) u.voice = preferred;
  speechSynthesis.speak(u);
}

export function speakAsPhone(
  text: string,
  options: PhoneVoiceOptions = {}
): void {
  const native = troposRunAudio();
  if (!native) {
    speakOnWeb(text, options);
    return;
  }
  void native
    .speak({
      text,
      rate: options.rate ?? PHONE_VOICE_RATE,
      lang: "en-GB",
      interrupt: options.interrupt ?? false,
    })
    .catch(() => {
      markTroposRunAudioMissing();
      speakOnWeb(text, options);
    });
}
