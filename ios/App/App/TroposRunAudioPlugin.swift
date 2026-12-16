import AVFoundation
import Capacitor
import Foundation

/// Native iOS run voice cues with background playback and music ducking.
///
/// WebKit's `window.speechSynthesis` stops speaking once the iPhone screen
/// locks and does not configure `AVAudioSession` with `.duckOthers` /
/// `.notifyOthersOnDeactivation`, so cues either go silent in a pocket or
/// permanently stop Spotify / Apple Music. This plugin speaks run cues
/// directly via `AVSpeechSynthesizer` on a `.playback` + `.voicePrompt`
/// audio session that ducks background music while speaking and cleanly
/// restores other apps' volume as soon as the queue finishes.
///
/// `src/lib/troposRunAudioPlugin.ts` is the TypeScript side; registered by
/// `TroposBridgeViewController`.
@objc(TroposRunAudioPlugin)
final class TroposRunAudioPlugin: CAPPlugin, CAPBridgedPlugin, AVSpeechSynthesizerDelegate {
    let identifier = "TroposRunAudioPlugin"
    let jsName = "TroposRunAudio"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "prime", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "speak", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise)
    ]

    // Touched on the main queue only so synthesizer state and audio session
    // activation stay serialized.
    private let synthesizer = AVSpeechSynthesizer()
    private var sessionConfigured = false
    private var pendingUtterances = 0

    override func load() {
        super.load()
        DispatchQueue.main.async {
            self.synthesizer.delegate = self
        }
    }

    @objc func prime(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.configureAudioSession()
            call.resolve(["ok": true])
        }
    }

    @objc func speak(_ call: CAPPluginCall) {
        let text = call.getString("text")?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if text.isEmpty {
            call.resolve(["spoken": false])
            return
        }
        let interrupt = call.getBool("interrupt") ?? false
        let requestedRate = call.getDouble("rate") ?? 0.9
        let lang = call.getString("lang") ?? "en-GB"

        DispatchQueue.main.async {
            self.configureAudioSession()
            self.activateAudioSession()

            if interrupt && self.synthesizer.isSpeaking {
                self.synthesizer.stopSpeaking(at: .immediate)
                self.pendingUtterances = 0
            }

            let utterance = AVSpeechUtterance(string: text)
            utterance.voice = Self.pickBestVoice(preferredLang: lang)
            // Web Speech API default rate is 1.0 (coach config defaults to 0.9);
            // scale relative to iOS's AVSpeechUtteranceDefaultSpeechRate (~0.5).
            let clampedScale = max(0.65, min(1.35, requestedRate))
            let scaled = Float(Double(AVSpeechUtteranceDefaultSpeechRate) * clampedScale)
            utterance.rate = max(
                AVSpeechUtteranceMinimumSpeechRate,
                min(AVSpeechUtteranceMaximumSpeechRate, scaled)
            )
            utterance.pitchMultiplier = 1.0
            utterance.volume = 1.0

            self.pendingUtterances += 1
            self.synthesizer.speak(utterance)
            call.resolve(["spoken": true])
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if self.synthesizer.isSpeaking {
                self.synthesizer.stopSpeaking(at: .immediate)
            }
            self.pendingUtterances = 0
            self.deactivateAudioSession()
            call.resolve(["ok": true])
        }
    }

    // MARK: - AVSpeechSynthesizerDelegate

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        DispatchQueue.main.async {
            self.pendingUtterances = max(0, self.pendingUtterances - 1)
            if self.pendingUtterances == 0 && !self.synthesizer.isSpeaking {
                self.deactivateAudioSession()
            }
        }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        DispatchQueue.main.async {
            self.pendingUtterances = max(0, self.pendingUtterances - 1)
            if self.pendingUtterances == 0 && !self.synthesizer.isSpeaking {
                self.deactivateAudioSession()
            }
        }
    }

    // MARK: - Audio Session

    private func configureAudioSession() {
        if sessionConfigured { return }
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(
                .playback,
                mode: .voicePrompt,
                options: [.duckOthers, .mixWithOthers, .interruptSpokenAudioAndMixWithOthers]
            )
            sessionConfigured = true
        } catch {
            // Leave unconfigured so the next cue can retry.
        }
    }

    private func activateAudioSession() {
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setActive(true, options: [])
        } catch {
            // Speaking still proceeds even if audio session activation is denied.
        }
    }

    private func deactivateAudioSession() {
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setActive(false, options: [.notifyOthersOnDeactivation])
        } catch {
            // Ignore deactivation races when another audio route already took over.
        }
    }

    private static func pickBestVoice(preferredLang: String) -> AVSpeechSynthesisVoice? {
        let voices = AVSpeechSynthesisVoice.speechVoices()
        let lowerPref = preferredLang.lowercased()
        let english = voices.filter { $0.language.lowercased().hasPrefix("en") }

        let ranked = english.sorted { lhs, rhs in
            let lScore = voiceScore(lhs, preferredLang: lowerPref)
            let rScore = voiceScore(rhs, preferredLang: lowerPref)
            return lScore > rScore
        }
        return ranked.first ?? AVSpeechSynthesisVoice(language: preferredLang)
    }

    private static func voiceScore(_ voice: AVSpeechSynthesisVoice, preferredLang: String) -> Int {
        var score = 0
        let lang = voice.language.lowercased()
        if lang == preferredLang {
            score += 30
        } else if lang.hasPrefix("en-gb") {
            score += 25
        } else if lang.hasPrefix("en-us") {
            score += 15
        }
        if #available(iOS 16.0, *), voice.quality == .premium {
            score += 60
        } else if voice.quality == .enhanced {
            score += 40
        }
        return score
    }
}
