import Foundation
import WatchConnectivity
import os

/// Where a state the Watch never got, or one not kept, is written down:
/// both failed silently, so a Watch showing an old run left no trace.
private let watchLog = Logger(subsystem: "app.tropos", category: "watch-run")

/// The phone owns the run. This class only moves snapshots and commands across
/// WatchConnectivity and retains unhandled input until the web run engine acks it.
final class WatchRunCoordinator: NSObject, WCSessionDelegate {
    static let shared = WatchRunCoordinator()

    var onEvent: ((String, [String: Any]) -> Void)?

    private let lock = NSRecursiveLock()
    private var snapshot: [String: Any]?
    private var commands: [[String: Any]] = []
    private var heartRates: [[String: Any]] = []
    private var liftSnapshot: [String: Any]?
    private var liftCommands: [[String: Any]] = []
    private var enabled = false
    private var retiredSessionIds: [String] = []
    private var retiredLiftSessionIds: [String] = []
    private let maxRetiredSessionIds = 64
    // Shared by applicationContext and sendMessage. Persist it before either
    // channel sends so delayed messages cannot resurrect an older session.
    private var transportGeneration = 0.0
    private let maxCommands = 32
    // One representative sample per five-second bucket covers a six-hour run
    // in the protected recovery file without rewriting it for every beat.
    private let maxHeartRates = 5000
    private let maxSeenHeartRateIds = 24000
    private var seenHeartRateIds: Set<String> = []
    private var seenHeartRateOrder: [String] = []
    private var restoredHeartRateBuckets: Set<Int64> = []
    private let activeMaxAgeMs = 6.0 * 60 * 60 * 1000
    private let reviewMaxAgeMs = 7.0 * 24 * 60 * 60 * 1000
    private var releaseEnabled: Bool {
        Bundle.main.object(forInfoDictionaryKey: "TroposConnectedTrainingEnabled") as? String == "YES"
    }

    private var stateURL: URL {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return support.appendingPathComponent("TroposWatchRun", isDirectory: true)
            .appendingPathComponent("state.json")
    }

    private override init() {
        super.init()
        restore()
        if !releaseEnabled {
            retireSession(snapshot?["sessionId"] as? String)
            retireLiftSession(liftSnapshot?["sessionId"] as? String)
            enabled = false
            snapshot = nil
            commands.removeAll()
            heartRates.removeAll()
            liftSnapshot = nil
            liftCommands.removeAll()
            seenHeartRateIds.removeAll()
            seenHeartRateOrder.removeAll()
            restoredHeartRateBuckets.removeAll()
            advanceTransportGeneration()
            _ = persist()
        }
        if WCSession.isSupported() {
            WCSession.default.delegate = self
            WCSession.default.activate()
        }
    }

    func status() -> [String: Any] {
        _ = expireStaleSession()
        lock.lock()
        defer { lock.unlock() }
        let available = releaseEnabled && WCSession.isSupported()
        let activated = available && WCSession.default.activationState == .activated
        var result: [String: Any] = [
            "available": available,
            "paired": activated && WCSession.default.isPaired,
            "installed": activated && WCSession.default.isWatchAppInstalled,
            "reachable": activated && WCSession.default.isReachable,
            "enabled": enabled
        ]
        if let sessionId = snapshot?["sessionId"] as? String,
           let phase = snapshot?["phase"] as? String,
           phase == "running" || phase == "paused" {
            result["activeSessionId"] = sessionId
        }
        if let liftId = liftSnapshot?["sessionId"] as? String,
           liftSnapshot?["allDone"] as? Bool != true {
            result["activeLiftSessionId"] = liftId
        }
        return result
    }

    @discardableResult func setEnabled(_ value: Bool) -> Bool {
        if value && !releaseEnabled { return false }
        lock.lock()
        let previousEnabled = enabled
        let previousSnapshot = snapshot
        let previousRetiredSessionIds = retiredSessionIds
        let previousCommands = commands
        let previousHeartRates = heartRates
        let previousLiftSnapshot = liftSnapshot
        let previousRetiredLiftSessionIds = retiredLiftSessionIds
        let previousLiftCommands = liftCommands
        let previousSeenHeartRateIds = seenHeartRateIds
        let previousSeenHeartRateOrder = seenHeartRateOrder
        let previousRestoredBuckets = restoredHeartRateBuckets
        let previousTransportGeneration = transportGeneration
        enabled = value
        if !value {
            retireSession(snapshot?["sessionId"] as? String)
            retireLiftSession(liftSnapshot?["sessionId"] as? String)
            snapshot = nil
            commands.removeAll()
            heartRates.removeAll()
            liftSnapshot = nil
            liftCommands.removeAll()
            seenHeartRateIds.removeAll()
            seenHeartRateOrder.removeAll()
            restoredHeartRateBuckets.removeAll()
            advanceTransportGeneration()
        }
        guard persist() else {
            enabled = previousEnabled
            snapshot = previousSnapshot
            retiredSessionIds = previousRetiredSessionIds
            commands = previousCommands
            heartRates = previousHeartRates
            liftSnapshot = previousLiftSnapshot
            retiredLiftSessionIds = previousRetiredLiftSessionIds
            liftCommands = previousLiftCommands
            seenHeartRateIds = previousSeenHeartRateIds
            seenHeartRateOrder = previousSeenHeartRateOrder
            restoredHeartRateBuckets = previousRestoredBuckets
            transportGeneration = previousTransportGeneration
            lock.unlock()
            return false
        }
        if !value { send(["kind": "clear"]) }
        lock.unlock()
        emitStatus()
        return true
    }

    func publish(_ newSnapshot: [String: Any]) -> Bool {
        lock.lock()
        guard releaseEnabled && enabled,
              let incomingSessionId = newSnapshot["sessionId"] as? String,
              !incomingSessionId.isEmpty,
              !retiredSessionIds.contains(incomingSessionId) else {
            lock.unlock()
            return false
        }
        if let current = snapshot,
           (current["sessionId"] as? String) == (newSnapshot["sessionId"] as? String) {
            let currentRevision = current["revision"] as? Int ?? -1
            let nextRevision = newSnapshot["revision"] as? Int ?? -1
            let currentPhase = current["phase"] as? String ?? ""
            let nextPhase = newSnapshot["phase"] as? String ?? ""
            let currentSaveRank = saveRank(current["saveStatus"] as? String)
            let nextSaveRank = saveRank(newSnapshot["saveStatus"] as? String)
            let currentTime = current["recordedAtMs"] as? Double ?? 0
            let nextTime = newSnapshot["recordedAtMs"] as? Double ?? 0
            // A delayed web publish must never return a finished run to
            // recording, or replace a local/server save receipt with an
            // earlier state. Phase changes require a new session revision.
            if nextRevision < currentRevision ||
                (nextRevision == currentRevision && nextPhase != currentPhase) ||
                (currentPhase == "review" && nextPhase != "review") ||
                nextSaveRank < currentSaveRank ||
                (nextRevision == currentRevision && nextTime < currentTime) {
                lock.unlock()
                return false
            }
        }
        let previousSnapshot = snapshot
        let previousRetiredSessionIds = retiredSessionIds
        let previousCommands = commands
        let previousHeartRates = heartRates
        let previousSeenHeartRateIds = seenHeartRateIds
        let previousSeenHeartRateOrder = seenHeartRateOrder
        let previousRestoredBuckets = restoredHeartRateBuckets
        let previousTransportGeneration = transportGeneration
        // The phone publishes every second while running. Only a new session,
        // revision, phase or save status needs the state file rewritten; the
        // figures in between are sent, not kept. The generation is clock-based,
        // so one restored from an older file still moves forward.
        let durable = previousSnapshot == nil ||
            (previousSnapshot?["sessionId"] as? String) != incomingSessionId ||
            (previousSnapshot?["revision"] as? Int) != (newSnapshot["revision"] as? Int) ||
            (previousSnapshot?["phase"] as? String) != (newSnapshot["phase"] as? String) ||
            (previousSnapshot?["saveStatus"] as? String) != (newSnapshot["saveStatus"] as? String)
        snapshot = newSnapshot
        advanceTransportGeneration()
        // Old commands can never act on a newly started session.
        let sessionId = incomingSessionId
        if previousSnapshot?["sessionId"] as? String != sessionId {
            retireSession(previousSnapshot?["sessionId"] as? String)
        }
        commands.removeAll { ($0["sessionId"] as? String) != sessionId }
        heartRates.removeAll { ($0["sessionId"] as? String) != sessionId }
        if previousSnapshot?["sessionId"] as? String != sessionId {
            seenHeartRateIds.removeAll()
            seenHeartRateOrder.removeAll()
            restoredHeartRateBuckets.removeAll()
        }
        if newSnapshot["saveStatus"] as? String != nil {
            // Summary has already consumed the beats. Keep only the small
            // saved/syncing status on the Watch, never raw samples or old
            // controls after the phone accepts a durable Save.
            commands.removeAll()
            heartRates.removeAll()
            seenHeartRateIds.removeAll()
            seenHeartRateOrder.removeAll()
            restoredHeartRateBuckets.removeAll()
        }
        guard !durable || persist() else {
            snapshot = previousSnapshot
            retiredSessionIds = previousRetiredSessionIds
            commands = previousCommands
            heartRates = previousHeartRates
            seenHeartRateIds = previousSeenHeartRateIds
            seenHeartRateOrder = previousSeenHeartRateOrder
            restoredHeartRateBuckets = previousRestoredBuckets
            transportGeneration = previousTransportGeneration
            lock.unlock()
            return false
        }
        send(["kind": "snapshot", "snapshot": newSnapshot])
        lock.unlock()
        if durable { emitStatus() }
        return true
    }

    private func saveRank(_ value: String?) -> Int {
        switch value {
        case "queued": return 1
        case "synced": return 2
        default: return 0
        }
    }

    @discardableResult func clear(_ sessionId: String?) -> Bool {
        lock.lock()
        if let sessionId = sessionId,
           sessionId != (snapshot?["sessionId"] as? String) {
            // A clear can outrun the first web snapshot, or arrive after a
            // newer run started. Retire its ID without erasing that newer
            // run. When native has no session, send a versioned clear so an
            // old Watch display is removed as well.
            let previousRetiredSessionIds = retiredSessionIds
            let previousTransportGeneration = transportGeneration
            retireSession(sessionId)
            if snapshot == nil && liftSnapshot == nil { advanceTransportGeneration() }
            guard persist() else {
                retiredSessionIds = previousRetiredSessionIds
                transportGeneration = previousTransportGeneration
                lock.unlock()
                return false
            }
            if snapshot == nil && liftSnapshot == nil { send(["kind": "clear"]) }
            lock.unlock()
            return true
        }
        let previousEnabled = enabled
        let previousSnapshot = snapshot
        let previousRetiredSessionIds = retiredSessionIds
        let previousCommands = commands
        let previousHeartRates = heartRates
        let previousLiftSnapshot = liftSnapshot
        let previousRetiredLiftSessionIds = retiredLiftSessionIds
        let previousLiftCommands = liftCommands
        let previousSeenHeartRateIds = seenHeartRateIds
        let previousSeenHeartRateOrder = seenHeartRateOrder
        let previousRestoredBuckets = restoredHeartRateBuckets
        let previousTransportGeneration = transportGeneration
        snapshot = nil
        retireSession(previousSnapshot?["sessionId"] as? String)
        advanceTransportGeneration()
        commands.removeAll()
        heartRates.removeAll()
        seenHeartRateIds.removeAll()
        seenHeartRateOrder.removeAll()
        restoredHeartRateBuckets.removeAll()
        if sessionId == nil {
            enabled = false
            retireLiftSession(previousLiftSnapshot?["sessionId"] as? String)
            liftSnapshot = nil
            liftCommands.removeAll()
        }
        guard persist() else {
            enabled = previousEnabled
            snapshot = previousSnapshot
            retiredSessionIds = previousRetiredSessionIds
            commands = previousCommands
            heartRates = previousHeartRates
            liftSnapshot = previousLiftSnapshot
            retiredLiftSessionIds = previousRetiredLiftSessionIds
            liftCommands = previousLiftCommands
            seenHeartRateIds = previousSeenHeartRateIds
            seenHeartRateOrder = previousSeenHeartRateOrder
            restoredHeartRateBuckets = previousRestoredBuckets
            transportGeneration = previousTransportGeneration
            lock.unlock()
            return false
        }
        if let activeLift = liftSnapshot {
            send(["kind": "liftSnapshot", "snapshot": activeLift])
        } else {
            send(["kind": "clear"])
        }
        lock.unlock()
        emitStatus()
        return true
    }

    func pendingCommands() -> [[String: Any]] {
        _ = expireStaleSession()
        lock.lock()
        defer { lock.unlock() }
        let nowMs = Date().timeIntervalSince1970 * 1000
        return commands.filter { ($0["expiresAtMs"] as? Double ?? 0) > nowMs }
    }

    func pendingHeartRates() -> [[String: Any]] {
        _ = expireStaleSession()
        lock.lock()
        defer { lock.unlock() }
        return heartRates
    }

    func acknowledge(_ acknowledgment: [String: Any]) -> Bool {
        guard let commandId = acknowledgment["commandId"] as? String,
              let sessionId = acknowledgment["sessionId"] as? String else { return false }
        lock.lock()
        guard let index = commands.firstIndex(where: {
            ($0["commandId"] as? String) == commandId &&
            ($0["sessionId"] as? String) == sessionId
        }) else {
            lock.unlock()
            return false
        }
        let command = commands.remove(at: index)
        guard persist() else {
            commands.insert(command, at: index)
            lock.unlock()
            return false
        }
        lock.unlock()
        send(["kind": "ack", "ack": acknowledgment])
        return true
    }

    // MARK: Lifting Companion

    func publishLift(_ newSnapshot: [String: Any]) -> Bool {
        lock.lock()
        guard releaseEnabled && enabled,
              let incomingSessionId = newSnapshot["sessionId"] as? String,
              !incomingSessionId.isEmpty,
              !retiredLiftSessionIds.contains(incomingSessionId) else {
            lock.unlock()
            return false
        }
        if let current = liftSnapshot,
           (current["sessionId"] as? String) == incomingSessionId {
            let currentRevision = current["revision"] as? Int ?? -1
            let nextRevision = newSnapshot["revision"] as? Int ?? -1
            let currentTime = current["recordedAtMs"] as? Double ?? 0
            let nextTime = newSnapshot["recordedAtMs"] as? Double ?? 0
            if nextRevision < currentRevision ||
                (nextRevision == currentRevision && nextTime < currentTime) {
                lock.unlock()
                return false
            }
        }
        let previousLiftSnapshot = liftSnapshot
        let previousRetiredLiftSessionIds = retiredLiftSessionIds
        let previousLiftCommands = liftCommands
        let previousTransportGeneration = transportGeneration
        let durable = previousLiftSnapshot == nil ||
            (previousLiftSnapshot?["sessionId"] as? String) != incomingSessionId ||
            (previousLiftSnapshot?["revision"] as? Int) != (newSnapshot["revision"] as? Int) ||
            (previousLiftSnapshot?["allDone"] as? Bool) != (newSnapshot["allDone"] as? Bool)
        liftSnapshot = newSnapshot
        advanceTransportGeneration()
        if previousLiftSnapshot?["sessionId"] as? String != incomingSessionId {
            retireLiftSession(previousLiftSnapshot?["sessionId"] as? String)
        }
        liftCommands.removeAll { ($0["sessionId"] as? String) != incomingSessionId }
        if newSnapshot["allDone"] as? Bool == true {
            liftCommands.removeAll()
        }
        guard !durable || persist() else {
            liftSnapshot = previousLiftSnapshot
            retiredLiftSessionIds = previousRetiredLiftSessionIds
            liftCommands = previousLiftCommands
            transportGeneration = previousTransportGeneration
            lock.unlock()
            return false
        }
        send(["kind": "liftSnapshot", "snapshot": newSnapshot])
        lock.unlock()
        if durable { emitStatus() }
        return true
    }

    @discardableResult func clearLift(_ sessionId: String?) -> Bool {
        lock.lock()
        if let sessionId = sessionId,
           sessionId != (liftSnapshot?["sessionId"] as? String) {
            let previousRetiredLiftSessionIds = retiredLiftSessionIds
            let previousTransportGeneration = transportGeneration
            retireLiftSession(sessionId)
            if liftSnapshot == nil { advanceTransportGeneration() }
            guard persist() else {
                retiredLiftSessionIds = previousRetiredLiftSessionIds
                transportGeneration = previousTransportGeneration
                lock.unlock()
                return false
            }
            if liftSnapshot == nil {
                if let activeRun = snapshot {
                    send(["kind": "snapshot", "snapshot": activeRun])
                } else {
                    send(["kind": "liftClear"])
                }
            }
            lock.unlock()
            return true
        }
        let previousLiftSnapshot = liftSnapshot
        let previousRetiredLiftSessionIds = retiredLiftSessionIds
        let previousLiftCommands = liftCommands
        let previousTransportGeneration = transportGeneration
        liftSnapshot = nil
        retireLiftSession(previousLiftSnapshot?["sessionId"] as? String)
        advanceTransportGeneration()
        liftCommands.removeAll()
        guard persist() else {
            liftSnapshot = previousLiftSnapshot
            retiredLiftSessionIds = previousRetiredLiftSessionIds
            liftCommands = previousLiftCommands
            transportGeneration = previousTransportGeneration
            lock.unlock()
            return false
        }
        if let activeRun = snapshot {
            send(["kind": "snapshot", "snapshot": activeRun])
        } else {
            send(["kind": "liftClear"])
        }
        lock.unlock()
        emitStatus()
        return true
    }

    func pendingLiftCommands() -> [[String: Any]] {
        _ = expireStaleSession()
        lock.lock()
        defer { lock.unlock() }
        let nowMs = Date().timeIntervalSince1970 * 1000
        return liftCommands.filter { ($0["expiresAtMs"] as? Double ?? 0) > nowMs }
    }

    func acknowledgeLift(_ acknowledgment: [String: Any]) -> Bool {
        guard let commandId = acknowledgment["commandId"] as? String,
              let sessionId = acknowledgment["sessionId"] as? String else { return false }
        lock.lock()
        guard let index = liftCommands.firstIndex(where: {
            ($0["commandId"] as? String) == commandId &&
            ($0["sessionId"] as? String) == sessionId
        }) else {
            lock.unlock()
            return false
        }
        let command = liftCommands.remove(at: index)
        guard persist() else {
            liftCommands.insert(command, at: index)
            lock.unlock()
            return false
        }
        lock.unlock()
        send(["kind": "liftAck", "ack": acknowledgment])
        return true
    }

    private func accept(_ payload: [String: Any], replyHandler: (([String: Any]) -> Void)? = nil) {
        _ = expireStaleSession()
        guard let kind = payload["kind"] as? String else {
            replyHandler?(["received": false])
            return
        }
        switch kind {
        case "command":
            guard let command = payload["command"] as? [String: Any],
                  let sessionId = command["sessionId"] as? String,
                  let commandId = command["commandId"] as? String,
                  let action = command["action"] as? String,
                  ["pause", "resume", "end"].contains(action),
                  let expectedRevision = command["expectedRevision"] as? Int else {
                replyHandler?(["received": false])
                return
            }
            lock.lock()
            let currentId = snapshot?["sessionId"] as? String
            let currentRevision = snapshot?["revision"] as? Int
            let currentPhase = snapshot?["phase"] as? String ?? "unknown"
            let nowMs = Date().timeIntervalSince1970 * 1000
            let previousCommands = commands
            commands.removeAll { ($0["expiresAtMs"] as? Double ?? 0) <= nowMs }
            if commands.count != previousCommands.count && !persist() {
                commands = previousCommands
                lock.unlock()
                replyHandler?(["received": false])
                return
            }
            let isCurrent = releaseEnabled && enabled && sessionId == currentId && expectedRevision == currentRevision
            let isDuplicate = commands.contains { ($0["commandId"] as? String) == commandId }
            if isCurrent && !isDuplicate && commands.count < maxCommands {
                let createdAtMs = nowMs
                let sanitized: [String: Any] = [
                    "sessionId": sessionId,
                    "commandId": commandId,
                    "expectedRevision": expectedRevision,
                    "action": action,
                    "createdAtMs": createdAtMs,
                    "expiresAtMs": createdAtMs + 8_000
                ]
                commands.append(sanitized)
                guard persist() else {
                    commands.removeLast()
                    lock.unlock()
                    replyHandler?(["received": false])
                    return
                }
                lock.unlock()
                emit("watchCommand", sanitized)
                replyHandler?(["received": true])
            } else {
                lock.unlock()
                // A transport receipt is never an acceptance of the action.
                replyHandler?(["received": isDuplicate])
                if !isDuplicate {
                    send(["kind": "ack", "ack": [
                        "sessionId": sessionId,
                        "commandId": commandId,
                        "revision": currentRevision ?? -1,
                        "phase": currentPhase,
                        "accepted": false,
                        "reason": "stale_or_unavailable"
                    ]])
                }
            }
        case "liftCommand":
            guard let command = payload["command"] as? [String: Any],
                  let sessionId = command["sessionId"] as? String, !sessionId.isEmpty,
                  let commandId = command["commandId"] as? String, !commandId.isEmpty,
                  let action = command["action"] as? String,
                  ["log_set", "skip_rest", "extend_rest"].contains(action),
                  let expectedRevision = command["expectedRevision"] as? Int else {
                replyHandler?(["received": false])
                return
            }
            lock.lock()
            let currentId = liftSnapshot?["sessionId"] as? String
            let currentRevision = liftSnapshot?["revision"] as? Int
            let currentAllDone = liftSnapshot?["allDone"] as? Bool ?? false
            let nowMs = Date().timeIntervalSince1970 * 1000
            let previousLiftCommands = liftCommands
            liftCommands.removeAll { ($0["expiresAtMs"] as? Double ?? 0) <= nowMs }
            if liftCommands.count != previousLiftCommands.count && !persist() {
                liftCommands = previousLiftCommands
                lock.unlock()
                replyHandler?(["received": false])
                return
            }
            let isCurrent = releaseEnabled && enabled && !currentAllDone &&
                sessionId == currentId && expectedRevision == currentRevision
            let isDuplicate = liftCommands.contains { ($0["commandId"] as? String) == commandId }
            if isCurrent && !isDuplicate && liftCommands.count < maxCommands {
                let createdAtMs = nowMs
                var sanitized: [String: Any] = [
                    "sessionId": sessionId,
                    "commandId": commandId,
                    "expectedRevision": expectedRevision,
                    "action": action,
                    "createdAtMs": createdAtMs,
                    "expiresAtMs": createdAtMs + 8_000
                ]
                if let exIdx = command["exerciseIndex"] as? Int, (0...200).contains(exIdx) {
                    sanitized["exerciseIndex"] = exIdx
                }
                if let setIdx = command["setIndex"] as? Int, (0...200).contains(setIdx) {
                    sanitized["setIndex"] = setIdx
                }
                if let weight = command["weightDisplay"] as? Double,
                   weight.isFinite, (0...1500).contains(weight) {
                    sanitized["weightDisplay"] = weight
                }
                if let reps = command["reps"] as? Int, (0...999).contains(reps) {
                    sanitized["reps"] = reps
                }
                if let deltaSeconds = command["deltaSeconds"] as? Int, (1...300).contains(deltaSeconds) {
                    sanitized["deltaSeconds"] = deltaSeconds
                }
                liftCommands.append(sanitized)
                guard persist() else {
                    liftCommands.removeLast()
                    lock.unlock()
                    replyHandler?(["received": false])
                    return
                }
                lock.unlock()
                emit("watchLiftCommand", sanitized)
                replyHandler?(["received": true])
            } else {
                lock.unlock()
                replyHandler?(["received": isDuplicate])
                if !isDuplicate {
                    send(["kind": "liftAck", "ack": [
                        "sessionId": sessionId,
                        "commandId": commandId,
                        "revision": currentRevision ?? -1,
                        "accepted": false,
                        "reason": "stale_or_unavailable"
                    ]])
                }
            }
        case "heartRate":
            guard let sample = payload["sample"] as? [String: Any],
                  let sessionId = sample["sessionId"] as? String,
                  let sampleId = sample["sampleId"] as? String,
                  let timestampMs = sample["timestampMs"] as? Double,
                  let bpm = sample["bpm"] as? Double,
                  timestampMs.isFinite, timestampMs > 0, timestampMs < 8.64e15,
                  bpm.isFinite, (30...250).contains(bpm) else {
                replyHandler?(["received": false])
                return
            }
            lock.lock()
            let isCurrent = releaseEnabled && enabled &&
                (snapshot?["sessionId"] as? String) == sessionId &&
                (snapshot?["saveStatus"] as? String) == nil
            let isDuplicate = seenHeartRateIds.contains(sampleId) ||
                heartRates.contains { ($0["sampleId"] as? String) == sampleId }
            let bucket = Int64((timestampMs / 5000).rounded(.down))
            if isCurrent && restoredHeartRateBuckets.contains(bucket) {
                // A sample from a bucket recovered after process death may be
                // a retransmission whose ID was coalesced away. The durable
                // representative already covers this five-second interval.
                lock.unlock()
                replyHandler?(["received": true])
                return
            }
            if isCurrent && !isDuplicate {
                let sanitized: [String: Any] = [
                    "sessionId": sessionId,
                    "sampleId": sampleId,
                    "timestampMs": timestampMs,
                    "bpm": bpm
                ]
                let hasBucket = heartRates.contains {
                    guard let savedMs = $0["timestampMs"] as? Double else { return false }
                    return Int64((savedMs / 5000).rounded(.down)) == bucket
                }
                if !hasBucket {
                    let previousHeartRates = heartRates
                    heartRates.append(sanitized)
                    if heartRates.count > maxHeartRates {
                        heartRates.removeFirst(heartRates.count - maxHeartRates)
                    }
                    guard persist() else {
                        heartRates = previousHeartRates
                        lock.unlock()
                        replyHandler?(["received": false])
                        return
                    }
                }
                seenHeartRateIds.insert(sampleId)
                seenHeartRateOrder.append(sampleId)
                if seenHeartRateOrder.count > maxSeenHeartRateIds {
                    seenHeartRateIds.remove(seenHeartRateOrder.removeFirst())
                }
                lock.unlock()
                emit("heartRateSample", sanitized)
            } else {
                lock.unlock()
            }
            replyHandler?(["received": isCurrent])
        default:
            replyHandler?(["received": false])
        }
    }

    private func send(_ payload: [String: Any]) {
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        if session.activationState == .activated && session.isWatchAppInstalled {
            var outbound = payload
            let kind = payload["kind"] as? String
            if kind == "snapshot" || kind == "clear" || kind == "liftSnapshot" || kind == "liftClear" {
                // All callers of state sends hold `lock` while this value is
                // read, so the context and direct message carry one version.
                outbound["transportGeneration"] = transportGeneration
                do {
                    try session.updateApplicationContext(outbound)
                } catch {
                    watchLog.error("Watch state not sent to the Watch: \(error.localizedDescription, privacy: .public)")
                }
            } else {
                session.transferUserInfo(outbound)
            }
            if session.isReachable {
                session.sendMessage(outbound, replyHandler: nil, errorHandler: nil)
            }
        }
    }

    private func advanceTransportGeneration() {
        let nowMs = floor(Date().timeIntervalSince1970 * 1000)
        transportGeneration = max(transportGeneration + 1, nowMs)
    }

    private func retireSession(_ sessionId: String?) {
        guard let sessionId = sessionId, !sessionId.isEmpty else { return }
        retiredSessionIds.removeAll { $0 == sessionId }
        retiredSessionIds.append(sessionId)
        if retiredSessionIds.count > maxRetiredSessionIds {
            retiredSessionIds.removeFirst(retiredSessionIds.count - maxRetiredSessionIds)
        }
    }

    private func retireLiftSession(_ sessionId: String?) {
        guard let sessionId = sessionId, !sessionId.isEmpty else { return }
        retiredLiftSessionIds.removeAll { $0 == sessionId }
        retiredLiftSessionIds.append(sessionId)
        if retiredLiftSessionIds.count > maxRetiredSessionIds {
            retiredLiftSessionIds.removeFirst(retiredLiftSessionIds.count - maxRetiredSessionIds)
        }
    }

    private func emit(_ name: String, _ data: [String: Any]) {
        DispatchQueue.main.async { [weak self] in self?.onEvent?(name, data) }
    }

    private func emitStatus() { emit("connectionChanged", status()) }

    private func persist() -> Bool {
        let state: [String: Any] = [
            "enabled": enabled,
            "transportGeneration": transportGeneration,
            "retiredSessionIds": retiredSessionIds,
            "snapshot": snapshot ?? NSNull(),
            "commands": commands,
            "heartRates": heartRates,
            "retiredLiftSessionIds": retiredLiftSessionIds,
            "liftSnapshot": liftSnapshot ?? NSNull(),
            "liftCommands": liftCommands
        ]
        guard let data = try? JSONSerialization.data(withJSONObject: state) else {
            watchLog.error("Run state could not be written as JSON")
            return false
        }
        let folder = stateURL.deletingLastPathComponent()
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            // Commands must remain writable with the iPhone locked after its
            // first unlock. A failed atomic write is never acknowledged.
            try data.write(to: stateURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            return true
        } catch {
            watchLog.error("Run state not kept: \(error.localizedDescription, privacy: .public)")
            return false
        }
    }

    private func restore() {
        guard let data = try? Data(contentsOf: stateURL),
              let state = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }
        enabled = state["enabled"] as? Bool ?? false
        let restoredGeneration = state["transportGeneration"] as? Double ?? 0
        transportGeneration = restoredGeneration.isFinite &&
            restoredGeneration >= 0 && restoredGeneration < 8.64e15
            ? restoredGeneration : 0
        retiredSessionIds = Array((state["retiredSessionIds"] as? [String] ?? []).suffix(maxRetiredSessionIds))
        snapshot = state["snapshot"] as? [String: Any]
        commands = state["commands"] as? [[String: Any]] ?? []
        heartRates = state["heartRates"] as? [[String: Any]] ?? []
        retiredLiftSessionIds = Array((state["retiredLiftSessionIds"] as? [String] ?? []).suffix(maxRetiredSessionIds))
        liftSnapshot = state["liftSnapshot"] as? [String: Any]
        liftCommands = state["liftCommands"] as? [[String: Any]] ?? []
        seenHeartRateOrder = heartRates.compactMap { $0["sampleId"] as? String }
        seenHeartRateIds = Set(seenHeartRateOrder)
        restoredHeartRateBuckets = Set(heartRates.compactMap {
            guard let ms = $0["timestampMs"] as? Double,
                  ms.isFinite, ms > 0, ms < 8.64e15 else { return nil }
            return Int64((ms / 5000).rounded(.down))
        })
        // A same-account relaunch may preserve Watch preference, but a stale
        // run or lift and its commands must expire with the phone's session.
        _ = expireStaleSession()
        if snapshot == nil {
            commands.removeAll()
            heartRates.removeAll()
            seenHeartRateIds.removeAll()
            seenHeartRateOrder.removeAll()
            restoredHeartRateBuckets.removeAll()
        }
        if liftSnapshot == nil {
            liftCommands.removeAll()
        }
    }

    /// Apply the phone's recovery windows while this process is still alive,
    /// too. Incoming Watch events and status reads can wake a stale session.
    private func expireStaleSession() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        let now = Date().timeIntervalSince1970 * 1000
        var runExpired = false
        var liftExpired = false

        if let currentRun = snapshot {
            let recordedAt = currentRun["recordedAtMs"] as? Double ?? 0
            let maxAge = currentRun["phase"] as? String == "review"
                ? reviewMaxAgeMs : activeMaxAgeMs
            if !recordedAt.isFinite || recordedAt <= 0 ||
                recordedAt > now + 60_000 || now - recordedAt > maxAge {
                self.snapshot = nil
                retireSession(currentRun["sessionId"] as? String)
                commands.removeAll()
                heartRates.removeAll()
                seenHeartRateIds.removeAll()
                seenHeartRateOrder.removeAll()
                restoredHeartRateBuckets.removeAll()
                runExpired = true
            }
        }

        if let currentLift = liftSnapshot {
            let recordedAt = currentLift["recordedAtMs"] as? Double ?? 0
            if !recordedAt.isFinite || recordedAt <= 0 ||
                recordedAt > now + 60_000 || now - recordedAt > activeMaxAgeMs {
                self.liftSnapshot = nil
                retireLiftSession(currentLift["sessionId"] as? String)
                liftCommands.removeAll()
                liftExpired = true
            }
        }

        guard runExpired || liftExpired else { return false }
        advanceTransportGeneration()
        _ = persist()
        if let activeRun = snapshot {
            send(["kind": "snapshot", "snapshot": activeRun])
        } else if let activeLift = liftSnapshot {
            send(["kind": "liftSnapshot", "snapshot": activeLift])
        } else if runExpired {
            send(["kind": "clear"])
        } else {
            send(["kind": "liftClear"])
        }
        return true
    }

    // MARK: WCSessionDelegate

    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        emitStatus()
        if activationState == .activated {
            _ = expireStaleSession()
            lock.lock()
            if transportGeneration <= 0 {
                advanceTransportGeneration()
                _ = persist()
            }
            if let snapshot = snapshot {
                send(["kind": "snapshot", "snapshot": snapshot])
            } else if let liftSnapshot = liftSnapshot {
                send(["kind": "liftSnapshot", "snapshot": liftSnapshot])
            } else {
                send(["kind": "clear"])
            }
            lock.unlock()
        }
    }

    func sessionDidBecomeInactive(_ session: WCSession) { emitStatus() }
    func sessionDidDeactivate(_ session: WCSession) {
        session.activate()
        emitStatus()
    }
    func sessionWatchStateDidChange(_ session: WCSession) { emitStatus() }
    func sessionReachabilityDidChange(_ session: WCSession) { emitStatus() }
    func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        accept(message)
    }
    func session(_ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
        accept(message, replyHandler: replyHandler)
    }
    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
        accept(userInfo)
    }
}
