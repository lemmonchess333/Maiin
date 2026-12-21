import SwiftUI

struct WatchRunView: View {
    @ObservedObject var model: WatchRunModel
    @State private var confirmEnd = false

    private var runningColor: Color { Color("Running") }

    /// What the run is doing, said once, in the bar beside the clock. As a
    /// heading in the page it took a row the small watch does not have: on
    /// a 40 mm watch it pushed Pause off the screen.
    private var title: String {
        if model.sessionId == nil { return "Tropos Run" }
        if model.saveStatus != nil { return "Saved" }
        if model.phase == "paused" { return "Paused" }
        if model.phase == "review" { return "Finished" }
        return "Running"
    }

    var body: some View {
        NavigationStack {
            TimelineView(.periodic(from: .now, by: 5)) { timeline in
                ScrollView {
                    VStack(alignment: .leading, spacing: 6) {
                        if model.sessionId == nil {
                            Text(model.message)
                                .font(.footnote)
                        } else {
                            if let step = model.step {
                                stepView(step)
                            }
                            if model.phase != "review", let ghost = model.ghostLabel {
                                HStack(spacing: 4) {
                                    Image(systemName: model.ghostAhead == true ? "chevron.up" : model.ghostAhead == false ? "chevron.down" : "minus")
                                        .font(.caption2.weight(.bold))
                                        .foregroundStyle(model.ghostAhead == true ? runningColor : Color.secondary)
                                        .accessibilityHidden(true)
                                    Text(ghost)
                                        .font(.footnote.weight(.semibold))
                                        .monospacedDigit()
                                        .lineLimit(1)
                                }
                                .accessibilityElement(children: .combine)
                                .accessibilityLabel("Ghost: \(ghost)")
                            }
                            HStack(alignment: .firstTextBaseline, spacing: 6) {
                                metric("Time", value: duration(model.elapsedSeconds))
                                metric("Distance", value: model.distanceText)
                            }
                            HStack(alignment: .firstTextBaseline, spacing: 6) {
                                metric("Pace", value: model.paceText)
                                metric("Heart", value: heartRate(at: timeline.date))
                            }
                            if !model.message.isEmpty {
                                Text(model.message).font(.footnote).foregroundStyle(.secondary)
                            }
                            if model.phase != "review", let lastUpdate = model.lastUpdate,
                               timeline.date.timeIntervalSince(lastUpdate) > 15 {
                                Text("Last update \(lastUpdate, style: .time)")
                                    .font(.caption2).foregroundStyle(.secondary)
                            }
                            if model.phase != "review" {
                                Button(model.isPaused ? "Resume" : "Pause") {
                                    model.sendCommand(model.isPaused ? "resume" : "pause")
                                }
                                .disabled(!model.canControl)
                                Button("End run") { confirmEnd = true }
                                    .disabled(!model.canControl)
                                    .tint(runningColor)
                            }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 4)
                }
            }
            .navigationTitle {
                Text(title).foregroundStyle(runningColor)
            }
            .navigationBarTitleDisplayMode(.inline)
            .confirmationDialog("End run on iPhone?", isPresented: $confirmEnd) {
                Button("End run", role: .destructive) { model.sendCommand("end") }
            } message: {
                Text("You will review and save it on your iPhone.")
            }
        }
    }

    /// The structured run's live step, as the phone's step shell draws it:
    /// its heading in the effort's colour, the prescription, what is left,
    /// and the step after it.
    @ViewBuilder
    private func stepView(_ step: WatchRunStep) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            if step.isComplete {
                Text("All steps complete")
                    .font(.headline)
                Text("End the run when you’re ready")
                    .font(.footnote).foregroundStyle(.secondary)
            } else {
                if let eyebrow = step.eyebrow {
                    Text(eyebrow)
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(effortColor(step.effort))
                        .lineLimit(2)
                }
                if let headline = step.headline {
                    Text(headline)
                        .font(.headline)
                        .lineLimit(3)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let left = remaining(step) {
                    Text(left)
                        .font(.system(.title2).weight(.bold))
                        .monospacedDigit()
                }
                if let progress = step.progress {
                    ProgressView(value: progress)
                        .tint(effortColor(step.effort))
                        .accessibilityHidden(true)
                }
                Text(step.next.map { "Next: \($0)" } ?? "Last step")
                    .font(.footnote).foregroundStyle(.secondary)
                    .lineLimit(2)
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }

    /// Work in the run's coral, easier steps softer, recovery neutral, as
    /// the phone's step strip colours them.
    private func effortColor(_ effort: String?) -> Color {
        switch effort {
        case "work": return runningColor
        case "recovery": return .secondary
        default: return runningColor.opacity(0.75)
        }
    }

    /// The phone's figure for what is left: a countdown for a timed step, or
    /// distance in the runner's own units matching IntervalStepShell.tsx.
    private func remaining(_ step: WatchRunStep) -> String? {
        if let seconds = step.remainingSeconds { return duration(seconds) }
        if let meters = step.remainingMeters {
            let m = max(0, meters)
            if model.usesMiles {
                if m >= 400 {
                    return String(format: "%.2f mi", m / 1609.344)
                }
                return "\(Int((m * 1.0936133).rounded())) yd"
            }
            if m >= 1000 {
                return String(format: "%.2f km", m / 1000)
            }
            return "\(Int(m.rounded())) m"
        }
        return nil
    }

    /// One figure of the run. The two in a row share the width evenly, and
    /// a unit is set small beside its figure ("5:26" then "/km"), so
    /// "152 bpm" stays on one line on the smallest watch.
    private func metric(_ title: String, value: String) -> some View {
        let parts = value.split(separator: " ", maxSplits: 1)
        let figure = parts.first.map(String.init) ?? value
        let unit = parts.count > 1 ? String(parts[1]) : nil
        return VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption2).foregroundStyle(.secondary)
            HStack(alignment: .firstTextBaseline, spacing: 2) {
                Text(figure)
                    .font(.system(.title3).weight(.bold))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                if let unit {
                    Text(unit)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(title), \(value)")
    }

    private func duration(_ seconds: Double) -> String {
        let total = max(0, Int(seconds))
        let hours = total / 3600
        let minutes = (total % 3600) / 60
        let secs = total % 60
        if hours > 0 {
            return String(format: "%d:%02d:%02d", hours, minutes, secs)
        }
        return String(format: "%d:%02d", minutes, secs)
    }

    private func heartRate(at date: Date) -> String {
        if model.phase == "review" { return "—" }
        guard let sampleDate = model.lastHeartRate,
              date.timeIntervalSince(sampleDate) <= 15,
              let bpm = model.heartRateBpm else { return "—" }
        return "\(bpm) bpm"
    }
}
