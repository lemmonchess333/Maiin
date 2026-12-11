import SwiftUI

/// Live lifting companion view on Apple Watch: sentence-case labels, lifting
/// purple accent (`Color("Lifting")`), live 1-second rest countdown with
/// `+15s` / `Skip rest`, instant `-`/`+` weight and rep steppers, and a
/// prominent 1-tap "Log set" button.
struct WatchLiftView: View {
    @ObservedObject var model: WatchLiftModel

    private var liftingColor: Color { Color("Lifting") }

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { timeline in
            let now = timeline.date
            let resting = model.isResting(at: now)
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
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
        }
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
        VStack(alignment: .leading, spacing: 8) {
            Text("Rest")
                .font(.headline)
                .foregroundStyle(liftingColor)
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
                Button("Skip rest") {
                    model.skipRest()
                }
                .disabled(!model.canControl)
                .tint(liftingColor)
            }
        }
    }

    private var activeSetView: some View {
        VStack(alignment: .leading, spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Set \(model.setNumber) of \(model.totalSets)")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(liftingColor)
                Text(model.exerciseName.isEmpty ? model.workoutName : model.exerciseName)
                    .font(.headline)
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
            }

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
        VStack(alignment: .leading, spacing: 2) {
            Text(label)
                .font(.caption2)
                .foregroundStyle(.secondary)
            HStack(spacing: 4) {
                Button(action: onDecrement) {
                    Image(systemName: "minus")
                        .font(.body.weight(.bold))
                        .frame(maxWidth: .infinity, minHeight: 34)
                }
                .buttonStyle(.bordered)
                .accessibilityLabel(decrementLabel)

                Text(value)
                    .font(.system(.body).weight(.bold))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.75)
                    .frame(minWidth: 64, alignment: .center)

                Button(action: onIncrement) {
                    Image(systemName: "plus")
                        .font(.body.weight(.bold))
                        .frame(maxWidth: .infinity, minHeight: 34)
                }
                .buttonStyle(.bordered)
                .accessibilityLabel(incrementLabel)
            }
        }
    }

    private func formatRest(_ totalSeconds: Int) -> String {
        let clamped = max(0, totalSeconds)
        return String(format: "%d:%02d", clamped / 60, clamped % 60)
    }
}
