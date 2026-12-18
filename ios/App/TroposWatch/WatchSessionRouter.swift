import Combine
import Foundation
import WatchConnectivity

/// The active companion mode shown on the Watch: a phone-owned run, a
/// phone-owned lifting workout, or the idle prompt when neither is active.
enum WatchCompanionMode: Equatable {
    case idle
    case run
    case lift
}

/// Sole `WCSessionDelegate` on watchOS. WatchConnectivity permits only one
/// delegate and one `applicationContext` per process, so this router owns the
/// transport generation high-water mark and dispatches run and lifting payloads
/// cleanly to `WatchRunModel` and `WatchLiftModel`.
final class WatchSessionRouter: NSObject, ObservableObject, WCSessionDelegate {
    let run: WatchRunModel
    let lift: WatchLiftModel

    @Published private(set) var activeMode: WatchCompanionMode = .idle

    let releaseEnabled: Bool

    private let generationKey = "TroposWatchTransportGeneration"
    private var highestTransportGeneration: Double
    private var appliedGenerationThisLaunch = false
    private var cancellables: Set<AnyCancellable> = []
    #if targetEnvironment(simulator)
    private var sampleHeartbeat: Timer?
    #endif

    override init() {
        let enabled = Bundle.main.object(forInfoDictionaryKey: "TroposConnectedTrainingEnabled") as? String == "YES"
        self.releaseEnabled = enabled
        let storedGeneration = UserDefaults.standard.double(forKey: "TroposWatchTransportGeneration")
        self.highestTransportGeneration = (storedGeneration.isFinite && storedGeneration >= 0) ? storedGeneration : 0
        self.run = WatchRunModel(releaseEnabled: enabled)
        self.lift = WatchLiftModel(releaseEnabled: enabled)
        super.init()

        // Recompute the active Watch screen whenever either model enters or
        // leaves a session (including local 6-hour expiry timers).
        run.$sessionId
            .combineLatest(lift.$sessionId)
            .receive(on: DispatchQueue.main)
            .sink { [weak self] runId, liftId in
                self?.reconcileMode(runId: runId, liftId: liftId)
            }
            .store(in: &cancellables)

        #if targetEnvironment(simulator)
        if enabled, let sample = UserDefaults.standard.string(forKey: WatchSample.launchArgument) {
            playSample(sample)
            return
        }
        #endif

        guard enabled else { return }
        if WCSession.isSupported() {
            let connection = WCSession.default
            connection.delegate = self
            connection.activate()
        }
    }

    private func reconcileMode(runId: String?, liftId: String?) {
        if runId != nil && liftId != nil {
            // Keep whichever companion is currently foregrounded when both
            // happen to hold a session; default to run on first transition.
            if activeMode == .idle {
                activeMode = .run
            }
        } else if runId != nil {
            activeMode = .run
        } else if liftId != nil {
            activeMode = .lift
        } else {
            activeMode = .idle
        }
    }

    /// A snapshot and its fast direct copy carry the same generation. The
    /// high-water mark survives a Watch process restart; only the current
    /// application context may replay that generation on the new process.
    private func acceptStateGeneration(_ payload: [String: Any]) -> Bool {
        guard let generation = payload["transportGeneration"] as? Double,
              generation.isFinite, generation > 0, generation < 8.64e15,
              generation >= highestTransportGeneration,
              generation > highestTransportGeneration || !appliedGenerationThisLaunch else {
            return false
        }
        highestTransportGeneration = generation
        appliedGenerationThisLaunch = true
        UserDefaults.standard.set(generation, forKey: generationKey)
        return true
    }

    private func receive(_ payload: [String: Any]) {
        DispatchQueue.main.async { [weak self] in
            self?.route(payload)
        }
    }

    private func route(_ payload: [String: Any]) {
        guard let kind = payload["kind"] as? String else { return }
        switch kind {
        case "snapshot":
            if run.handleSnapshot(payload, acceptGeneration: { self.acceptStateGeneration(payload) }) {
                activeMode = .run
            }
        case "ack":
            run.handleAck(payload)
        case "liftSnapshot":
            if lift.handleSnapshot(payload, acceptGeneration: { self.acceptStateGeneration(payload) }) {
                activeMode = .lift
            }
        case "liftAck":
            lift.handleAck(payload)
        case "liftClear":
            guard acceptStateGeneration(payload) else { return }
            lift.resetFromRouter(message: "Start a workout on your iPhone")
        case "clear":
            guard acceptStateGeneration(payload) else { return }
            run.resetFromRouter(message: "Start a run on your iPhone")
            lift.resetFromRouter(message: "Start a workout on your iPhone")
            activeMode = .idle
        default:
            break
        }
    }

    // MARK: WCSessionDelegate

    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        let reachable = session.isReachable
        DispatchQueue.main.async { [weak self] in
            self?.run.updateReachability(reachable, onActivation: true)
            self?.lift.updateReachability(reachable, onActivation: true)
        }
        if !session.receivedApplicationContext.isEmpty {
            receive(session.receivedApplicationContext)
        }
    }

    func sessionReachabilityDidChange(_ session: WCSession) {
        let reachable = session.isReachable
        DispatchQueue.main.async { [weak self] in
            self?.run.updateReachability(reachable, onActivation: false)
            self?.lift.updateReachability(reachable, onActivation: false)
        }
    }

    func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        receive(message)
    }

    func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        receive(applicationContext)
    }

    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
        receive(userInfo)
    }
}

#if targetEnvironment(simulator)
/// A session for the Watch simulator, which runs with no iPhone app beside
/// it and so is never sent one. `-TroposWatchSample <name>` at launch plays
/// the phone's part: the payload `watchRunBridge.ts` or `watchLiftBridge.ts`
/// would send, through the same `route(_:)`, sent again every five seconds
/// as the phone's heartbeat is. ios-screens.yml's `watch` job launches each
/// name and takes a picture of the screen it draws.
///
/// Compiled for the simulator alone: a build for a watch carries none of it.
enum WatchSample {
    static let launchArgument = "TroposWatchSample"
    static let heartRateBpm = 152

    /// `idle` has no payload: the screen before a session starts.
    static func payload(_ name: String, startedAt: Date, now: Date = Date()) -> [String: Any]? {
        let nowMs = now.timeIntervalSince1970 * 1000

        func lift(_ changes: [String: Any] = [:]) -> [String: Any] {
            var snapshot: [String: Any] = [
                "sessionId": "sample-lift",
                "revision": 3,
                "recordedAtMs": nowMs,
                "workoutName": "Upper body",
                "exerciseIndex": 0,
                "exerciseName": "Bench press",
                "setIndex": 1,
                "setNumber": 2,
                "totalSets": 4,
                "isBodyweight": false,
                "isTimed": false,
                "weightUnit": "kg",
                "weightStep": 2.5,
                "weightDisplay": 60.0,
                "reps": 8,
                "allDone": false,
                "setsDone": 1
            ]
            snapshot.merge(changes) { _, changed in changed }
            return ["kind": "liftSnapshot", "transportGeneration": nowMs, "snapshot": snapshot]
        }

        func run(_ changes: [String: Any] = [:]) -> [String: Any] {
            var snapshot: [String: Any] = [
                "sessionId": "sample-run",
                "revision": 12,
                "phase": "running",
                "recordedAtMs": nowMs,
                "elapsedSeconds": 754.0,
                "distanceMeters": 2310.0,
                "paceSecondsPerKm": 326.0,
                "distanceLabel": "2.31 km",
                "paceLabel": "5:26 /km"
            ]
            snapshot.merge(changes) { _, changed in changed }
            return ["kind": "snapshot", "transportGeneration": nowMs, "snapshot": snapshot]
        }

        switch name {
        case "lift-set":
            return lift()
        case "lift-rest":
            return lift([
                "setIndex": 2,
                "setNumber": 3,
                "setsDone": 2,
                "restEndsAtMs": startedAt.addingTimeInterval(95).timeIntervalSince1970 * 1000
            ])
        case "lift-done":
            return lift(["allDone": true, "setsDone": 14])
        case "run":
            return run()
        case "run-step":
            return run(["step": [
                "index": 3,
                "total": 14,
                "eyebrow": "HARD · REP 2/6",
                "headline": "400 m at 4:35–4:45 /km",
                "effort": "work",
                "remainingMeters": 240.0,
                "progress": 0.4,
                "next": "Recover"
            ] as [String: Any]])
        case "run-paused":
            return run(["phase": "paused"])
        case "run-finished":
            return run(["phase": "review"])
        case "run-saved":
            return run(["phase": "review", "saveStatus": "synced"])
        default:
            return nil
        }
    }
}

extension WatchSessionRouter {
    fileprivate func playSample(_ name: String) {
        // As a watch beside its phone: the buttons are drawn live, not greyed.
        run.usesSampleHeartRate = true
        run.updateReachability(true, onActivation: true)
        lift.updateReachability(true, onActivation: true)
        let startedAt = Date()
        let beat = { [weak self] in
            guard let self, let payload = WatchSample.payload(name, startedAt: startedAt) else { return }
            self.route(payload)
            self.run.showSampleHeartRate(WatchSample.heartRateBpm)
        }
        beat()
        let heartbeat = Timer(timeInterval: 5, repeats: true) { _ in beat() }
        RunLoop.main.add(heartbeat, forMode: .common)
        sampleHeartbeat = heartbeat
    }
}
#endif
