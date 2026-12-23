import AVFoundation
import Capacitor
import Foundation

/// Native iOS run voice cues with background playback and music ducking.
///
/// WebKit's `window.speechSynthesis` stops speaking once the iPhone screen
/// locks and does not configure `AVAudioSession` with `.duckOthers` /
/// `.notifyOthersOnDeactivation`, so cues either go silent in a pocket or
/// permanently stop Spotify / Apple Music. This plugin says run cues itself
/// on a `.playback` + `.voicePrompt` audio session that ducks background
/// music while it talks and restores other apps' volume as soon as the queue
/// is empty.
///
/// A cue is either a coach's recorded clips (`playClips`, cut out of the
/// coach's one sound file in the app) or a line for the phone's own voice
/// (`speak`). Both wait in one queue, so a line the coach never recorded
/// keeps its place between two that were.
///
/// `src/lib/troposRunAudioPlugin.ts` is the TypeScript side; registered by
/// `TroposBridgeViewController`.
@objc(TroposRunAudioPlugin)
final class TroposRunAudioPlugin: CAPPlugin, CAPBridgedPlugin, AVSpeechSynthesizerDelegate, AVAudioPlayerDelegate {
    let identifier = "TroposRunAudioPlugin"
    let jsName = "TroposRunAudio"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "prime", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "speak", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "playClips", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise)
    ]

    private enum Item {
        case speech(AVSpeechUtterance)
        case clip(AVAudioPlayer)
    }

    // Touched on the main queue only so the queue, the synthesizer and the
    // audio session's activation stay serialized.
    private let synthesizer = AVSpeechSynthesizer()
    private var sessionConfigured = false
    private var waiting: [Item] = []
    // What is being said now. A delegate callback for anything else is a
    // line already stopped, and must not start the next one.
    private var saying: Item?

    override func load() {
        super.load()
        DispatchQueue.main.async {
            self.synthesizer.delegate = self
        }
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleInterruption(_:)),
            name: AVAudioSession.interruptionNotification,
            object: nil
        )
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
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

            self.say([.speech(utterance)], interrupt: interrupt)
            call.resolve(["spoken": true])
        }
    }

    /// Plays parts of one sound file in the app, in order. `file` is its path
    /// inside the web assets, and `clips` is flat pairs of byte offset and
    /// length. Answers `played: false`, having played none of them, when the
    /// file or any clip cannot be read, so the caller can speak the line.
    @objc func playClips(_ call: CAPPluginCall) {
        let file = call.getString("file") ?? ""
        let numbers = (call.getArray("clips") ?? []).compactMap { ($0 as? NSNumber)?.intValue }
        let interrupt = call.getBool("interrupt") ?? false
        guard
            !file.isEmpty, !file.contains(".."),
            !numbers.isEmpty, numbers.count % 2 == 0,
            let folder = bridge?.config.appLocation
        else {
            call.resolve(["played": false])
            return
        }
        let url = folder.appendingPathComponent(file)

        DispatchQueue.main.async {
            guard let players = self.clipPlayers(in: url, offsetsAndLengths: numbers) else {
                call.resolve(["played": false])
                return
            }
            self.say(players.map { .clip($0) }, interrupt: interrupt)
            call.resolve(["played": true])
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.silence()
            self.deactivateAudioSession()
            call.resolve(["ok": true])
        }
    }

    // MARK: - The queue

    private func say(_ items: [Item], interrupt: Bool) {
        configureAudioSession()
        activateAudioSession()
        if interrupt { silence() }
        waiting.append(contentsOf: items)
        if saying == nil { sayNext() }
    }

    private func sayNext() {
        while !waiting.isEmpty {
            let item = waiting.removeFirst()
            saying = item
            switch item {
            case .speech(let utterance):
                synthesizer.speak(utterance)
                return
            case .clip(let player):
                if player.play() { return }
                // A clip that will not start is skipped, and the next is said.
            }
        }
        saying = nil
        deactivateAudioSession()
    }

    /// Stops what is being said and forgets what was waiting.
    private func silence() {
        let stopped = saying
        saying = nil
        waiting.removeAll()
        switch stopped {
        case .speech: synthesizer.stopSpeaking(at: .immediate)
        case .clip(let player): player.stop()
        case .none: break
        }
    }

    private func clipPlayers(in url: URL, offsetsAndLengths numbers: [Int]) -> [AVAudioPlayer]? {
        guard let handle = try? FileHandle(forReadingFrom: url) else { return nil }
        defer { try? handle.close() }
        var players: [AVAudioPlayer] = []
        for index in stride(from: 0, to: numbers.count, by: 2) {
            let offset = numbers[index]
            let length = numbers[index + 1]
            guard
                offset >= 0, length > 0,
                (try? handle.seek(toOffset: UInt64(offset))) != nil,
                let data = try? handle.read(upToCount: length), data.count == length,
                let player = try? AVAudioPlayer(data: data, fileTypeHint: AVFileType.mp3.rawValue)
            else { return nil }
            player.delegate = self
            player.prepareToPlay()
            players.append(player)
        }
        return players
    }

    /// A phone call or an alarm takes the sound away part way through a line,
    /// and the end of that line never comes. The line is dropped with the
    /// rest: by the time the call is over, none of it is true any more.
    @objc private func handleInterruption(_ notification: Notification) {
        guard
            let raw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
            AVAudioSession.InterruptionType(rawValue: raw) == .began
        else { return }
        DispatchQueue.main.async { self.silence() }
    }

    // MARK: - AVSpeechSynthesizerDelegate

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        finished(utterance)
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        finished(utterance)
    }

    private func finished(_ utterance: AVSpeechUtterance) {
        DispatchQueue.main.async {
            guard case .speech(let current)? = self.saying, current === utterance else { return }
            self.sayNext()
        }
    }

    // MARK: - AVAudioPlayerDelegate

    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        finished(player)
    }

    func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
        finished(player)
    }

    private func finished(_ player: AVAudioPlayer) {
        DispatchQueue.main.async {
            guard case .clip(let current)? = self.saying, current === player else { return }
            self.sayNext()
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
