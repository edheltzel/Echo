import EckoMenuCore
import SwiftUI

struct PanelView: View {
    @Bindable var model: AppModel

    var body: some View {
        Group {
            switch model.page {
            case .main: MainPage(model: model)
            case .settings: SettingsPage(model: model)
            }
        }
        .frame(width: Metrics.width, height: Metrics.height, alignment: .top)
    }
}

struct MainPage: View {
    @Bindable var model: AppModel

    private var p: MenuPresentation { model.presentation }

    var body: some View {
        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 14) {
                StatusCard(status: p.status, run: model.run)
                Card(title: "Sound") {
                    Row(title: "How Ecko sounds", titleIsLabel: true) {
                        Picker("How Ecko sounds", selection: Binding(get: { p.sound.mode }, set: { if let mode = $0 { model.select(mode) } })) {
                            Text("Speak").tag(OutputMode?.some(.speech))
                            Text("Sounds").tag(OutputMode?.some(.sounds))
                            Text("Silent").tag(OutputMode?.some(.silent))
                        }
                        .pickerStyle(.segmented)
                        .labelsHidden()
                        .controlSize(.small)
                        .fixedSize()
                        .disabled(!p.sound.enabled)
                    }
                    SwitchRow(row: p.switch(.feedback)) { model.toggle(.feedback) }
                    SwitchRow(row: p.switch(.microphone), divider: false) { model.toggle(.microphone) }
                }
                Card(title: "Alerts") {
                    SwitchRow(row: p.switch(.notifications)) { model.toggle(.notifications) }
                    Row(title: "Last banner", divider: false) {
                        Text(p.lastBanner)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                    .accessibilityElement(children: .combine)
                }
                Card(title: "Quiet time") {
                    QuietRow(quiet: p.quiet, snooze: model.snooze, resume: model.resume)
                }
                Card(title: "Replay") {
                    Row(title: "Recent lines", detail: p.replay.text, divider: false) {
                        Button(p.replay.buttonTitle, action: model.replay)
                            .controlSize(.small)
                            .disabled(!p.replay.enabled)
                    }
                }
            }
            .padding(Metrics.margin)
            Spacer(minLength: 0)
            Divider()
            FooterBar(model: model)
        }
    }
}

struct StatusCard: View {
    let status: MenuPresentation.Status
    let run: (MenuPresentation.StatusAction) -> Void

    var body: some View {
        HStack(spacing: 10) {
            StateDot(tone: status.tone, size: 12)
            VStack(alignment: .leading, spacing: 2) {
                Text(status.text)
                    .font(.headline)
                    .lineLimit(1)
                    .truncationMode(.tail)
                Text(status.detail)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .truncationMode(.tail)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityAddTraits(.isStaticText)
            .accessibilityLabel("Ecko status: \(status.text). \(status.detail)")
            .help(status.help)
            Spacer(minLength: 6)
            if let action = status.action {
                Button(action.title) { run(action) }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                    .fixedSize()
            }
        }
        .padding(.horizontal, 12)
        .frame(height: 62)
        .background(.quinary, in: RoundedRectangle(cornerRadius: Metrics.radius + 2))
        .accessibilityElement(children: .contain)
    }
}

struct QuietRow: View {
    let quiet: MenuPresentation.Quiet
    let snooze: (SnoozePreset) -> Void
    let resume: () -> Void

    var body: some View {
        if let label = quiet.snoozeLabel {
            Row(title: label, divider: false) {
                Button("Resume", action: resume)
                    .controlSize(.small)
            }
        } else {
            Row(title: "Snooze", info: "Mute everything for a while. Ecko comes back on its own.", divider: false) {
                HStack(spacing: 4) {
                    ForEach(SnoozePreset.allCases, id: \.self) { preset in
                        Button(preset.title) { snooze(preset) }
                            .controlSize(.small)
                            .help(preset.help)
                            .accessibilityLabel(preset.help)
                    }
                }
                .disabled(!quiet.enabled)
            }
        }
    }
}

struct FooterBar: View {
    @Bindable var model: AppModel

    var body: some View {
        HStack(spacing: 6) {
            Text(model.presentation.footer.version)
            StateDot(tone: model.presentation.footer.tone, size: 6)
            Text(model.presentation.footer.link)
            Spacer()
            Menu {
                Button("Open Dashboard", action: model.openDashboard)
                    .disabled(!model.presentation.dashboardEnabled)
                Button("Settings…") { model.showSettings() }
                    .keyboardShortcut(",")
                Divider()
                Button("About Ecko", action: model.showAbout)
                Button("Quit Ecko") { NSApp.terminate(nil) }
                    .keyboardShortcut("q")
            } label: {
                Image(systemName: "ellipsis.circle")
            }
            .menuStyle(.borderlessButton)
            .menuIndicator(.hidden)
            .fixedSize()
            .accessibilityLabel("More")
        }
        .font(.caption)
        .foregroundStyle(.secondary)
        .padding(.horizontal, Metrics.margin + 4)
        .frame(height: 36)
        .accessibilityElement(children: .contain)
    }
}
