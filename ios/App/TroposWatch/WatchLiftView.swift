import SwiftUI

/// Live lifting companion view on Apple Watch: sentence-case labels, lifting
/// purple accent (`Color("Lifting")`), live 1-second rest countdown with
/// `+15s` / `Skip rest`, instant `-`/`+` weight and rep steppers, and a
/// prominent 1-tap "Log set" button.
struct WatchLiftView: View {
    @ObservedObject var model: WatchLiftModel

    private var liftingColor: Color { Color("Lifting") }

    var body: some View {
        NavigationStack {
            TimelineView(.periodic(from: .now, by: 1)) { timeline in
                let now = timeline.date
                let resting = model.isResting(at: now)
                ScrollView {
                    VStack(alignment: .leading, spacing: 6) {
                        if model.allDone {
                            allDoneView
                        } else if resting {
                            restView(now: now)
                        } else {
                            activeSetView
                        }

                        if !model.message.isEmpty && !model.allDone {
                            Text(model.message)
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }

                        if !model.allDone, let lastUpdate = model.lastUpdate,
                           now.timeIntervalSince(lastUpdate) > 15 {
                            Text("Last update \(lastUpdate, style: .time)")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 4)
                }
                .navigationTitle {
                    Text(title(resting: resting)).foregroundStyle(liftingColor)
                }
                .navigationBarTitleDisplayMode(.inline)
            }
        }
    }

    /// Where the lifter is, said once, in the bar beside the clock: the
    /// set, or Rest. As a line in the page it took a row the small watch
    /// does not have, and on a 40 mm watch Log set and the rest buttons
    /// were off the screen. Once every set is done the page says so itself.
    private func title(resting: Bool) -> String {
        if model.allDone { return "" }
        if resting { return "Rest" }
        return "Set \(model.setNumber) of \(model.totalSets)"
    }

    private var allDoneView: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(model.workoutName)
                .font(.caption)
                .foregroundStyle(.secondary)
                .lineLimit(1)
            Text("All sets done")
                .font(.headline)
                .foregroundStyle(liftingColor)
            Text("\(model.setsDone) \(model.setsDone == 1 ? "set" : "sets") logged")
                .font(.system(.title3).weight(.bold))
                .monospacedDigit()
            Text("Finish workout on iPhone")
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
    }

    private func restView(now: Date) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(formatRest(model.remainingRestSeconds(at: now)))
                .font(.system(.largeTitle).weight(.bold))
                .monospacedDigit()
                .frame(maxWidth: .infinity, alignment: .leading)
            if !model.exerciseName.isEmpty {
                Text("Next: \(model.exerciseName) · Set \(model.setNumber) of \(model.totalSets)")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
            }
            HStack(spacing: 6) {
                Button("+15s") {
                    model.extendRest(deltaSeconds: 15)
                }
                .disabled(!model.canControl)
                Button {
                    model.skipRest()
                } label: {
                    // One line on the smallest watch, where half the
                    // width is too narrow for the two words at full size.
                    Text("Skip rest")
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }
                .disabled(!model.canControl)
                .tint(liftingColor)
            }
        }
    }

    private var activeSetView: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(model.exerciseName.isEmpty ? model.workoutName : model.exerciseName)
                .font(.headline)
                .lineLimit(2)
                .fixedSize(horizontal: false, vertical: true)

            stepperRow(
                label: "Weight",
                value: model.formattedWeight,
                decrementLabel: "Decrease weight",
                incrementLabel: "Increase weight",
                onDecrement: { model.adjustWeight(delta: -model.weightStep) },
                onIncrement: { model.adjustWeight(delta: model.weightStep) }
            )

            stepperRow(
                label: model.isTimed ? "Seconds" : "Reps",
                value: model.formattedReps,
                decrementLabel: model.isTimed ? "Decrease seconds" : "Decrease reps",
                incrementLabel: model.isTimed ? "Increase seconds" : "Increase reps",
                onDecrement: { model.adjustReps(delta: model.isTimed ? -5 : -1) },
                onIncrement: { model.adjustReps(delta: model.isTimed ? 5 : 1) }
            )

            Button {
                model.logSet()
            } label: {
                Text(model.pendingAction == "log_set" ? "Logging…" : "Log set")
                    .font(.headline)
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .tint(liftingColor)
            .disabled(!model.canControl)
        }
    }

    private func stepperRow(
        label: String,
        value: String,
        decrementLabel: String,
        incrementLabel: String,
        onDecrement: @escaping () -> Void,
        onIncrement: @escaping () -> Void
    ) -> some View {
        // No "Weight" or "Reps" line above the row: the figure carries its
        // unit ("60 kg", "8 reps"), and the two lines cost the small watch
        // the room Log set needs. VoiceOver still hears the name.
        HStack(spacing: 4) {
            Button(action: onDecrement) {
                Image(systemName: "minus")
                    .font(.body.weight(.bold))
                    .frame(maxWidth: .infinity, minHeight: 32)
            }
            .buttonStyle(.bordered)
            .accessibilityLabel(decrementLabel)

            Text(value)
                .font(.system(.body).weight(.bold))
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.75)
                .frame(minWidth: 64, alignment: .center)
                .accessibilityLabel("\(label), \(value)")

            Button(action: onIncrement) {
                Image(systemName: "plus")
                    .font(.body.weight(.bold))
                    .frame(maxWidth: .infinity, minHeight: 32)
            }
            .buttonStyle(.bordered)
            .accessibilityLabel(incrementLabel)
        }
    }

    private func formatRest(_ totalSeconds: Int) -> String {
        let clamped = max(0, totalSeconds)
        return String(format: "%d:%02d", clamped / 60, clamped % 60)
    }
}
