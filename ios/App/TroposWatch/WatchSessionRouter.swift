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
