import Combine
import Foundation
import WatchConnectivity
import WatchKit

/// Watch side of the lifting companion. The iPhone owns the workout, set
/// validation, PRs, rest timer notifications and Firestore save. This model
/// holds optimistic weight/rep stepper adjustments locally for instant wrist
/// responsiveness and sends explicit commands (`log_set`, `skip_rest`,
/// `extend_rest`) that the iPhone validates and acknowledges.
///
/// Pure WatchConnectivity: starts no HealthKit workout session so lifting
/// stays completely outside Apple Health write/share scope.
final class WatchLiftModel: ObservableObject {
    @Published private(set) var sessionId: String?
    @Published private(set) var revision = 0
    @Published private(set) var workoutName = "Workout"
    @Published private(set) var exerciseIndex = 0
    @Published private(set) var exerciseName = ""
    @Published private(set) var setIndex = 0
    @Published private(set) var setNumber = 1
    @Published private(set) var totalSets = 1
    @Published private(set) var isBodyweight = false
    @Published private(set) var isTimed = false
    @Published private(set) var weightUnit = "kg"
    @Published private(set) var weightStep = 2.5
    @Published private(set) var editedWeightDisplay = 0.0
    @Published private(set) var editedReps = 0
    @Published private(set) var restEndsAt: Date?
    @Published private(set) var allDone = false
    @Published private(set) var setsDone = 0
    @Published private(set) var lastUpdate: Date?
    @Published private(set) var pendingAction: String?
    @Published private(set) var message = "Start a workout on your iPhone"
    @Published private(set) var phoneReachable = false

    private var pendingCommandId: String?
    private var restEndWorkItem: DispatchWorkItem?
    private var lastRestEndHapticAt: Date?
    private var expiryTimer: Timer?
    private let activeMaxAge: TimeInterval = 6 * 60 * 60

    init(releaseEnabled: Bool) {
        if !releaseEnabled {
            message = "Watch workouts are coming soon"
            return
        }
        let timer = Timer(timeInterval: 30, repeats: true) { [weak self] _ in
            self?.expireLocalStateIfNeeded()
        }
        RunLoop.main.add(timer, forMode: .common)
        expiryTimer = timer
    }

    deinit {
        expiryTimer?.invalidate()
        restEndWorkItem?.cancel()
    }

    var canControl: Bool {
        sessionId != nil && !allDone &&
            pendingAction == nil && phoneReachable &&
            lastUpdate.map { Date().timeIntervalSince($0) <= 15 } == true
    }

    func isResting(at date: Date) -> Bool {
        guard let endsAt = restEndsAt else { return false }
        return endsAt > date
    }

    func remainingRestSeconds(at date: Date) -> Int {
        guard let endsAt = restEndsAt else { return 0 }
        return max(0, Int(ceil(endsAt.timeIntervalSince(date))))
    }

    var formattedWeight: String {
        if isBodyweight && editedWeightDisplay <= 0 {
            return "BW"
        }
        let rounded = (editedWeightDisplay * 100).rounded() / 100
        let numberText: String
        if rounded.truncatingRemainder(dividingBy: 1) == 0 {
            numberText = "\(Int(rounded))"
        } else if (rounded * 10).truncatingRemainder(dividingBy: 1) == 0 {
            numberText = String(format: "%.1f", rounded)
        } else {
            numberText = String(format: "%.2f", rounded)
        }
        let prefix = isBodyweight ? "+" : ""
        return "\(prefix)\(numberText) \(weightUnit)"
    }

    var formattedReps: String {
        isTimed ? "\(editedReps) sec" : "\(editedReps) reps"
    }

    /// Instant local adjustment with crisp Watch click feedback; sent to iPhone
    /// atomically when the athlete taps "Log set".
    func adjustWeight(delta: Double) {
        guard sessionId != nil, !allDone else { return }
        let next = max(0, min(1500, ((editedWeightDisplay + delta) * 100).rounded() / 100))
        if next != editedWeightDisplay {
            editedWeightDisplay = next
            WKInterfaceDevice.current().play(.click)
        }
    }

    func adjustReps(delta: Int) {
        guard sessionId != nil, !allDone else { return }
        let next = max(1, min(999, editedReps + delta))
        if next != editedReps {
            editedReps = next
            WKInterfaceDevice.current().play(.click)
        }
    }

    func logSet() {
        sendCommand(
            action: "log_set",
            extra: [
                "exerciseIndex": exerciseIndex,
                "setIndex": setIndex,
                "weightDisplay": editedWeightDisplay,
                "reps": editedReps
            ]
        )
    }

    func skipRest() {
        WKInterfaceDevice.current().play(.click)
        sendCommand(action: "skip_rest", extra: [:])
    }

    func extendRest(deltaSeconds: Int = 15) {
        WKInterfaceDevice.current().play(.click)
        sendCommand(action: "extend_rest", extra: ["deltaSeconds": deltaSeconds])
    }

    /// Schedules a single `.notification` buzz when the rest countdown hits 0:00.
    private func scheduleRestEndHaptic(for endsAt: Date?) {
        restEndWorkItem?.cancel()
        restEndWorkItem = nil
        guard let endsAt = endsAt else { return }
        let delay = endsAt.timeIntervalSinceNow
        guard delay > 0 else { return }
        let item = DispatchWorkItem { [weak self] in
            guard let self = self, self.restEndsAt == endsAt,
                  self.lastRestEndHapticAt != endsAt else { return }
            self.lastRestEndHapticAt = endsAt
            WKInterfaceDevice.current().play(.notification)
        }
        restEndWorkItem = item
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: item)
    }

    private func sendCommand(action: String, extra: [String: Any]) {
        guard canControl, let sessionId = sessionId,
              ["log_set", "skip_rest", "extend_rest"].contains(action) else { return }
        let commandId = UUID().uuidString
        pendingAction = action
        pendingCommandId = commandId
        message = action == "log_set" ? "Logging on iPhone…" : "Updating iPhone…"
        var command: [String: Any] = [
            "sessionId": sessionId,
            "commandId": commandId,
            "expectedRevision": revision,
            "action": action
        ]
        for (k, v) in extra {
            command[k] = v
        }
        WCSession.default.sendMessage(
            ["kind": "liftCommand", "command": command],
            replyHandler: { [weak self] reply in
                guard reply["received"] as? Bool == true else {
                    DispatchQueue.main.async {
                        self?.failCommand(commandId, message: "iPhone unavailable")
                    }
                    return
                }
            },
            errorHandler: { [weak self] _ in
                DispatchQueue.main.async {
                    self?.failCommand(commandId, message: "Phone disconnected")
                }
            }
        )
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self] in
            self?.failCommand(commandId, message: "No phone response")
        }
    }

    private func failCommand(_ commandId: String, message: String) {
        guard pendingCommandId == commandId else { return }
        pendingCommandId = nil
        pendingAction = nil
        self.message = message
        WKInterfaceDevice.current().play(.failure)
    }

    func updateReachability(_ reachable: Bool, onActivation: Bool) {
        phoneReachable = reachable
        expireLocalStateIfNeeded()
        guard !onActivation, sessionId != nil, !allDone else { return }
        if !reachable {
            message = "Phone disconnected"
        } else if lastUpdate.map({ Date().timeIntervalSince($0) > 15 }) ?? true {
            message = "Reconnecting to iPhone…"
        }
    }

    func resetFromRouter(message: String) {
        resetLocalState(message: message)
    }

    private func resetLocalState(message: String) {
        sessionId = nil
        revision = 0
        workoutName = "Workout"
        exerciseIndex = 0
        exerciseName = ""
        setIndex = 0
        setNumber = 1
        totalSets = 1
        isBodyweight = false
        isTimed = false
        weightUnit = "kg"
        weightStep = 2.5
        editedWeightDisplay = 0
        editedReps = 0
        restEndsAt = nil
        allDone = false
        setsDone = 0
        lastUpdate = nil
        pendingAction = nil
        pendingCommandId = nil
        lastRestEndHapticAt = nil
        scheduleRestEndHaptic(for: nil)
        self.message = message
    }

    private func expireLocalStateIfNeeded() {
        guard sessionId != nil else { return }
        guard let lastUpdate = lastUpdate,
              lastUpdate.timeIntervalSinceNow <= 60,
              Date().timeIntervalSince(lastUpdate) <= activeMaxAge else {
            resetLocalState(message: "Workout no longer available")
            return
        }
    }

    @discardableResult
    func handleSnapshot(_ payload: [String: Any], acceptGeneration: () -> Bool) -> Bool {
        guard let value = payload["snapshot"] as? [String: Any],
              let newSessionId = value["sessionId"] as? String, !newSessionId.isEmpty,
              let newRevision = value["revision"] as? Int, newRevision >= 0,
              let recordedAtMs = value["recordedAtMs"] as? Double,
              recordedAtMs.isFinite, recordedAtMs > 0, recordedAtMs < 8.64e15 else {
            return false
        }
        let isNewSession = newSessionId != sessionId
        if !isNewSession && newRevision < revision {
            return false
        }
        guard acceptGeneration() else { return false }

        let recordedAt = Date(timeIntervalSince1970: recordedAtMs / 1000)
        if recordedAt.timeIntervalSinceNow > 60 ||
            Date().timeIntervalSince(recordedAt) > activeMaxAge {
            resetLocalState(message: "Workout no longer available")
            return false
        }

        let previousRevision = revision
        let previousEx = exerciseIndex
        let previousSet = setIndex

        let nextEx = max(0, value["exerciseIndex"] as? Int ?? 0)
        let nextSet = max(0, value["setIndex"] as? Int ?? 0)
        let nextAllDone = value["allDone"] as? Bool ?? false
        let phoneWeight = Self.figure(value["weightDisplay"], 0...1500) ?? 0
        let phoneReps = max(0, min(999, value["reps"] as? Int ?? 0))

        sessionId = newSessionId
        revision = newRevision
        if let name = value["workoutName"] as? String, !name.isEmpty, name.count <= 64 {
            workoutName = name
        }
        exerciseIndex = nextEx
        if let exName = value["exerciseName"] as? String, exName.count <= 64 {
            exerciseName = exName
        }
        setIndex = nextSet
        setNumber = max(1, value["setNumber"] as? Int ?? 1)
        totalSets = max(1, value["totalSets"] as? Int ?? 1)
        isBodyweight = value["isBodyweight"] as? Bool ?? false
        isTimed = value["isTimed"] as? Bool ?? false
        if let unit = value["weightUnit"] as? String, ["kg", "lb"].contains(unit) {
            weightUnit = unit
        }
        weightStep = Self.figure(value["weightStep"], 0.25...50) ?? (weightUnit == "lb" ? 5.0 : 2.5)
        allDone = nextAllDone
        setsDone = max(0, value["setsDone"] as? Int ?? 0)

        let nextRestEndsAt: Date?
        if let restEndsAtMs = value["restEndsAtMs"] as? Double,
           restEndsAtMs.isFinite, restEndsAtMs > 0, restEndsAtMs < 8.64e15 {
            nextRestEndsAt = Date(timeIntervalSince1970: restEndsAtMs / 1000)
        } else {
            nextRestEndsAt = nil
            lastRestEndHapticAt = nil
        }
        if restEndsAt != nextRestEndsAt {
            restEndsAt = nextRestEndsAt
            scheduleRestEndHaptic(for: nextRestEndsAt)
        }

        // Only overwrite the athlete's local stepper adjustments when the
        // session, cursor, or revision advances — never on a 5s heartbeat tick.
        if isNewSession || newRevision > previousRevision || nextEx != previousEx || nextSet != previousSet {
            editedWeightDisplay = phoneWeight
            editedReps = max(1, phoneReps)
        }

        if isNewSession || newRevision > previousRevision || nextAllDone {
            pendingAction = nil
            pendingCommandId = nil
        }

        lastUpdate = recordedAt
        message = nextAllDone ? "Finish workout on iPhone" : ""
        return true
    }

    func handleAck(_ payload: [String: Any]) {
        guard let ack = payload["ack"] as? [String: Any],
              let commandId = ack["commandId"] as? String,
              commandId == pendingCommandId,
              ack["sessionId"] as? String == sessionId else { return }
        let completedAction = pendingAction
        pendingCommandId = nil
        pendingAction = nil
        if ack["accepted"] as? Bool == true {
            if let value = ack["revision"] as? Int {
                revision = max(revision, value)
            }
            message = ""
            if completedAction == "log_set" {
                WKInterfaceDevice.current().play(.success)
            }
        } else {
            let reason = ack["reason"] as? String
            if reason == "needs-confirmation" || reason == "validation-failed" {
                message = "Check weight on iPhone"
            } else {
                message = "iPhone did not update workout"
            }
            WKInterfaceDevice.current().play(.failure)
        }
    }

    private static func figure(_ value: Any?, _ range: ClosedRange<Double>) -> Double? {
        guard let number = value as? Double, number.isFinite, range.contains(number) else { return nil }
        return number
    }
}
