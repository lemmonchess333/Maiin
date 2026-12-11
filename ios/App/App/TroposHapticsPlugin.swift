import Capacitor
import CoreHaptics
import Foundation
import UIKit

/// Tropos's haptics: the presses, ticks and outcomes UIKit gives, and the
/// shapes in `src/lib/hapticPatterns.ts` played on Core Haptics.
///
/// Capacitor's Haptics plugin made a new `CHHapticEngine` for every
/// `vibrate` and played it at full strength for the whole length asked, so
/// a 10 ms "tick" was a hard buzz and a pattern of taps one long one. This
/// keeps one engine, started when first needed and again after the system
/// stops it, and keeps UIKit's generators prepared, so a haptic lands with
/// the touch. A shape is a list of taps (transients) and buzzes
/// (continuous events), each with its own intensity and sharpness, and an
/// optional curve over the whole that makes a buzz swell or fade.
///
/// Every call resolves, played or not: the web side reads a rejection as
/// "this build has no plugin" and goes back to Capacitor's.
/// `src/lib/troposHapticsPlugin.ts` is the other side; registered by
/// `TroposBridgeViewController`.
@objc(TroposHapticsPlugin)
final class TroposHapticsPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "TroposHapticsPlugin"
    let jsName = "TroposHaptics"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "impact", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "selection", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "notification", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startHold", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopHold", returnType: CAPPluginReturnPromise)
    ]

    private let supportsHaptics = CHHapticEngine.capabilitiesForHardware().supportsHaptics

    // Touched on the main queue only.
    private var engine: CHHapticEngine?
    private var engineRunning = false
    private var holdPlayer: CHHapticAdvancedPatternPlayer?
    private var impactGenerators: [String: UIImpactFeedbackGenerator] = [:]
    private var selectionGenerator: UISelectionFeedbackGenerator?
    private var notificationGenerator: UINotificationFeedbackGenerator?

    override func load() {
        super.load()
        DispatchQueue.main.async {
            // Warm the two most frequent UIKit generators on boot so the
            // very first tap lands without Taptic Engine wake latency.
            _ = self.impactGenerator("light")
            if self.selectionGenerator == nil {
                let generator = UISelectionFeedbackGenerator()
                generator.prepare()
                self.selectionGenerator = generator
            }
        }
    }

    // MARK: - UIKit's feedback

    /// `{ style: "light" | "medium" | "heavy" | "soft" | "rigid" }`
    @objc func impact(_ call: CAPPluginCall) {
        let style = call.getString("style") ?? "light"
        DispatchQueue.main.async {
            let generator = self.impactGenerator(style)
            generator.impactOccurred()
            generator.prepare()
            call.resolve()
        }
    }

    /// A value moving: a picker's detent, a segmented control's step.
    @objc func selection(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let generator: UISelectionFeedbackGenerator
            if let existing = self.selectionGenerator {
                generator = existing
            } else {
                let created = UISelectionFeedbackGenerator()
                created.prepare()
                self.selectionGenerator = created
                generator = created
            }
            generator.selectionChanged()
            generator.prepare()
            call.resolve()
        }
    }

    /// `{ type: "success" | "warning" | "error" }`
    @objc func notification(_ call: CAPPluginCall) {
        let type: UINotificationFeedbackGenerator.FeedbackType
        switch call.getString("type") {
        case "warning": type = .warning
        case "error": type = .error
        default: type = .success
        }
        DispatchQueue.main.async {
            let generator: UINotificationFeedbackGenerator
            if let existing = self.notificationGenerator {
                generator = existing
            } else {
                let created = UINotificationFeedbackGenerator()
                created.prepare()
                self.notificationGenerator = created
                generator = created
            }
            generator.notificationOccurred(type)
            generator.prepare()
            call.resolve()
        }
    }

    private func impactGenerator(_ name: String) -> UIImpactFeedbackGenerator {
        if let generator = impactGenerators[name] { return generator }
        let style: UIImpactFeedbackGenerator.FeedbackStyle
        switch name {
        case "medium": style = .medium
        case "heavy": style = .heavy
        case "soft": style = .soft
        case "rigid": style = .rigid
        default: style = .light
        }
        let generator = UIImpactFeedbackGenerator(style: style)
        generator.prepare()
        impactGenerators[name] = generator
        return generator
    }

    // MARK: - Shapes

    /// `{ events: [{ kind: "tap" | "buzz", at, duration?, intensity,
    /// sharpness }], curve?: [{ at, value }] }`, times in seconds.
    @objc func play(_ call: CAPPluginCall) {
        let events = Self.events(from: call.options["events"])
        let curves = Self.curves(from: call.options["curve"])
        DispatchQueue.main.async {
            guard self.supportsHaptics, !events.isEmpty else {
                call.resolve()
                return
            }
            _ = try? self.withEngine { (engine: CHHapticEngine) -> Void in
                let pattern = try CHHapticPattern(events: events, parameterCurves: curves)
                let player = try engine.makePlayer(with: pattern)
                try player.start(atTime: CHHapticTimeImmediate)
            }
            call.resolve()
        }
    }

    /// `{ duration }`: a buzz that swells from faint to firm over that many
    /// seconds and stops there, or at `stopHold`.
    @objc func startHold(_ call: CAPPluginCall) {
        let duration = min(30, max(0.1, Self.number(call.options["duration"]) ?? 1.5))
        DispatchQueue.main.async {
            self.stopHoldPlayer()
            guard self.supportsHaptics else {
                call.resolve()
                return
            }
            self.holdPlayer = try? self.withEngine {
                (engine: CHHapticEngine) -> CHHapticAdvancedPatternPlayer in
                let event = CHHapticEvent(
                    eventType: .hapticContinuous,
                    parameters: [
                        CHHapticEventParameter(parameterID: .hapticIntensity, value: 1),
                        CHHapticEventParameter(parameterID: .hapticSharpness, value: 0.3)
                    ],
                    relativeTime: 0,
                    duration: duration
                )
                let swell = CHHapticParameterCurve(
                    parameterID: .hapticIntensityControl,
                    controlPoints: [
                        CHHapticParameterCurve.ControlPoint(relativeTime: 0, value: 0.12),
                        CHHapticParameterCurve.ControlPoint(relativeTime: duration * 0.6, value: 0.45),
                        CHHapticParameterCurve.ControlPoint(relativeTime: duration, value: 0.85)
                    ],
                    relativeTime: 0
                )
                let edge = CHHapticParameterCurve(
                    parameterID: .hapticSharpnessControl,
                    controlPoints: [
                        CHHapticParameterCurve.ControlPoint(relativeTime: 0, value: -0.2),
                        CHHapticParameterCurve.ControlPoint(relativeTime: duration, value: 0.3)
                    ],
                    relativeTime: 0
                )
                let pattern = try CHHapticPattern(events: [event], parameterCurves: [swell, edge])
                let player = try engine.makeAdvancedPlayer(with: pattern)
                try player.start(atTime: CHHapticTimeImmediate)
                return player
            }
            call.resolve()
        }
    }

    @objc func stopHold(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.stopHoldPlayer()
            call.resolve()
        }
    }

    private func stopHoldPlayer() {
        try? holdPlayer?.stop(atTime: CHHapticTimeImmediate)
        holdPlayer = nil
    }

    // MARK: - The engine

    /// Runs `body` on a started engine. The system stops the engine when
    /// the app goes to the background, when audio is interrupted and after
    /// it has been idle, and a stop is not always reported in time, so a
    /// first failure starts the engine again and tries once more.
    private func withEngine<T>(_ body: (CHHapticEngine) throws -> T) throws -> T {
        do {
            return try body(try startedEngine())
        } catch {
            engineRunning = false
            return try body(try startedEngine())
        }
    }

    private func startedEngine() throws -> CHHapticEngine {
        if let engine = engine, engineRunning { return engine }
        let engine = try self.engine ?? makeEngine()
        try engine.start()
        engineRunning = true
        return engine
    }

    private func makeEngine() throws -> CHHapticEngine {
        let engine = try CHHapticEngine()
        engine.playsHapticsOnly = true
        engine.isAutoShutdownEnabled = true
        engine.stoppedHandler = { [weak self] _ in
            DispatchQueue.main.async { self?.engineRunning = false }
        }
        engine.resetHandler = { [weak self] in
            DispatchQueue.main.async {
                self?.engineRunning = false
                self?.holdPlayer = nil
            }
        }
        self.engine = engine
        return engine
    }

    // MARK: - Reading a shape

    private static func events(from raw: Any?) -> [CHHapticEvent] {
        let list = (raw as? [Any] ?? []).compactMap { $0 as? [String: Any] }
        return list.compactMap { event in
            guard let kind = event["kind"] as? String, let at = number(event["at"]) else {
                return nil
            }
            let parameters = [
                CHHapticEventParameter(
                    parameterID: .hapticIntensity,
                    value: unit(number(event["intensity"]) ?? 0.5)
                ),
                CHHapticEventParameter(
                    parameterID: .hapticSharpness,
                    value: unit(number(event["sharpness"]) ?? 0.5)
                )
            ]
            switch kind {
            case "tap":
                return CHHapticEvent(
                    eventType: .hapticTransient,
                    parameters: parameters,
                    relativeTime: max(0, at)
                )
            case "buzz":
                return CHHapticEvent(
                    eventType: .hapticContinuous,
                    parameters: parameters,
                    relativeTime: max(0, at),
                    duration: min(30, max(0.01, number(event["duration"]) ?? 0.1))
                )
            default:
                return nil
            }
        }
    }

    private static func curves(from raw: Any?) -> [CHHapticParameterCurve] {
        let points = (raw as? [Any] ?? [])
            .compactMap { $0 as? [String: Any] }
            .compactMap { point -> CHHapticParameterCurve.ControlPoint? in
                guard let at = number(point["at"]), let value = number(point["value"]) else {
                    return nil
                }
                return CHHapticParameterCurve.ControlPoint(
                    relativeTime: max(0, at),
                    value: unit(value)
                )
            }
        // Core Haptics takes at most 16 points a curve.
        guard points.count >= 2, points.count <= 16 else { return [] }
        return [
            CHHapticParameterCurve(
                parameterID: .hapticIntensityControl,
                controlPoints: points,
                relativeTime: 0
            )
        ]
    }

    private static func number(_ value: Any?) -> Double? {
        if let number = value as? NSNumber { return number.doubleValue }
        if let double = value as? Double { return double }
        return nil
    }

    private static func unit(_ value: Double) -> Float {
        Float(min(1, max(0, value)))
    }
}
