import EckoMenuCore
import SwiftUI

struct SettingsPage: View {
    @Bindable var model: AppModel

    var body: some View {
        VStack(spacing: 0) {
            ZStack {
                Text("Settings")
                    .font(.headline)
                    .accessibilityAddTraits(.isHeader)
                HStack {
                    Button(action: model.back) {
                        Image(systemName: "chevron.left")
                            .font(.body.weight(.semibold))
                            .frame(width: 24, height: 24)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.borderless)
                    .help("Back")
                    .accessibilityLabel("Back")
                    Spacer()
                }
            }
            .padding(.horizontal, Metrics.margin)
            .frame(height: 40)
            TabBar(selection: $model.tab)
            Divider()
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    switch model.tab {
                    case .general: GeneralTab(model: model)
                    case .voice: VoiceTab(model: model)
                    case .alerts: AlertsTab(model: model)
                    case .advanced: AdvancedTab(model: model)
                    }
                }
                .padding(Metrics.margin)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
    }
}

struct TabBar: View {
    @Binding var selection: AppModel.Tab

    var body: some View {
        HStack(spacing: 4) {
            ForEach(AppModel.Tab.allCases) { tab in
                Button {
                    selection = tab
                } label: {
                    VStack(spacing: 3) {
                        Image(systemName: tab.symbol)
                            .font(.system(size: 15))
                            .frame(height: 18)
                        Text(tab.title)
                            .font(.caption)
                    }
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .foregroundStyle(selection == tab ? AnyShapeStyle(.tint) : AnyShapeStyle(.secondary))
                    .background(selection == tab ? AnyShapeStyle(.quinary) : AnyShapeStyle(.clear), in: RoundedRectangle(cornerRadius: 7))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help("\(tab.title) (⌘\(tab.rawValue + 1))")
                .accessibilityLabel(tab.title)
                .accessibilityAddTraits(selection == tab ? [.isSelected] : [])
            }
        }
        .padding(.horizontal, Metrics.margin)
        .padding(.bottom, 8)
    }
}

struct GeneralTab: View {
    @Bindable var model: AppModel

    var body: some View {
        Card(title: "Startup") {
            Row(title: "Launch at Login", info: model.login == .unavailable ? "Install Ecko Menu with cli/ecko menubar install to start it at login." : "Start Ecko Menu when you log in.", divider: false, titleIsLabel: true) {
                Toggle("Launch at Login", isOn: Binding(get: { model.login == .on }, set: { model.setLogin($0) }))
                    .toggleStyle(.switch)
                    .controlSize(.small)
                    .labelsHidden()
                    .disabled(model.login == .unavailable)
                    .accessibilityLabel("Launch at Login")
            }
            .foregroundStyle(model.login == .unavailable ? .secondary : .primary)
        }
        Card(title: "Menu bar") {
            Row(title: "Icon", titleIsLabel: true) {
                Picker("Icon", selection: $model.iconStyle) {
                    ForEach(IconStyle.allCases, id: \.self) { style in
                        Label(style.title, systemImage: style.symbol(quiet: false)).tag(style)
                    }
                }
                .labelsHidden()
                .controlSize(.small)
                .fixedSize()
                .accessibilityLabel("Menu bar icon")
            }
            Row(title: "Dim when quiet", info: "Grey out the icon while Ecko is snoozed, muted or silent.", divider: false, titleIsLabel: true) {
                Toggle("Dim when quiet", isOn: $model.dimWhenQuiet)
                    .toggleStyle(.switch)
                    .controlSize(.small)
                    .labelsHidden()
                    .accessibilityLabel("Dim when quiet")
            }
        }
        Card(title: "Keyboard") {
            Row(title: "Mute everything", info: "A shortcut that works in any app. Press it again to unmute. While recording, Esc cancels and Delete clears.", divider: false) {
                HStack(spacing: 4) {
                    Button(model.recording ? "Type a shortcut…" : model.shortcut?.display ?? "Record Shortcut") {
                        model.recording ? model.stopRecording() : model.startRecording()
                    }
                    .controlSize(.small)
                    .accessibilityLabel(model.recording ? "Recording. Type a shortcut" : model.shortcut.map { "Mute shortcut \($0.spoken). Record a new one" } ?? "Record mute shortcut")
                    if model.shortcut != nil, !model.recording {
                        Button(action: model.clearShortcut) {
                            Image(systemName: "xmark.circle.fill")
                                .foregroundStyle(.secondary)
                        }
                        .buttonStyle(.borderless)
                        .help("Clear the shortcut")
                        .accessibilityLabel("Clear the mute shortcut")
                    }
                }
            }
        }
    }
}

struct VoiceTab: View {
    @Bindable var model: AppModel

    var body: some View {
        Card(title: "Voices") {
            Row(title: "Configured voices", info: "Personas in voices.json and the speech provider Ecko uses first.", divider: false) {
                Text(model.voices)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            .accessibilityElement(children: .combine)
        }
        Card(title: "Replay") {
            Row(title: "Lines per replay", info: "How many recent lines the Replay button speaks again.", divider: false, titleIsLabel: true) {
                Picker("Lines per replay", selection: $model.replayCount) {
                    ForEach(1...(model.state?.replayMax ?? 10), id: \.self) { n in
                        Text("\(n)").tag(n)
                    }
                }
                .labelsHidden()
                .controlSize(.small)
                .fixedSize()
                .accessibilityLabel("Lines per replay")
            }
        }
    }
}

struct AlertsTab: View {
    @Bindable var model: AppModel

    private var p: MenuPresentation { model.presentation }

    var body: some View {
        Card(title: "Banners") {
            SwitchRow(row: p.switch(.notifications)) { model.toggle(.notifications) }
            Row(title: "Last banner", divider: false) {
                Text(p.lastBanner)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            .accessibilityElement(children: .combine)
        }
        Card(title: "Sound") {
            SwitchRow(row: p.switch(.feedback), divider: false) { model.toggle(.feedback) }
        }
        Card(title: "Terminal") {
            Row(title: "Terminal notifications", info: "Terminal toasts are set per harness in config.json.", divider: false) {
                Button("Open config.json") { model.configURL.map(model.open) }
                    .controlSize(.small)
                    .disabled(model.configURL == nil)
            }
        }
    }
}

struct AdvancedTab: View {
    @Bindable var model: AppModel

    private var p: MenuPresentation { model.presentation }

    var body: some View {
        Card(title: "Service") {
            Row(title: "Ecko service", info: "Starts or stops the com.ecko LaunchAgent. Quitting this menu leaves the service running.", divider: false, titleIsLabel: true) {
                Toggle("Ecko service", isOn: Binding(get: { p.ecko.on }, set: { model.setEcko($0) }))
                    .toggleStyle(.switch)
                    .controlSize(.small)
                    .labelsHidden()
                    .disabled(!p.ecko.enabled)
                    .accessibilityLabel("Ecko service")
            }
        }
        Card(title: "Command line") {
            Row(title: "ecko command", info: p.tool.help, detail: model.toolResult ?? p.tool.help, divider: false) {
                Button(p.tool.buttonTitle, action: model.changeTool)
                    .controlSize(.small)
                    .disabled(p.tool.action == nil)
                    .accessibilityLabel(p.tool.title)
            }
        }
        Card(title: "Diagnostics") {
            Row(title: "Doctor", detail: model.doctorRunning ? "Running…" : model.doctor?.summary ?? "Checks the install, the service and the daemon") {
                HStack(spacing: 4) {
                    if model.doctor != nil {
                        Button("Copy", action: model.copyDoctorReport)
                            .controlSize(.small)
                            .help("Copy the full doctor report")
                            .accessibilityLabel("Copy the doctor report")
                    }
                    Button("Run", action: model.runDoctor)
                        .controlSize(.small)
                        .disabled(model.doctorRunning)
                        .accessibilityLabel("Run doctor")
                }
            }
            Row(title: "Log", detail: "~/Library/Logs/ecko.log") {
                Button("Open Log") { model.open(Places.log) }
                    .controlSize(.small)
            }
            Row(title: "Config", detail: model.state?.configPath ?? "Unknown until Ecko answers", divider: false) {
                Button("Open") { model.configURL.map(model.open) }
                    .controlSize(.small)
                    .disabled(model.configURL == nil)
                    .accessibilityLabel("Open config.json")
            }
        }
    }
}
