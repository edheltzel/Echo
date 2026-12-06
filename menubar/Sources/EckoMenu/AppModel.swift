import AppKit
import EckoMenuCore
import Observation

@MainActor
@Observable
final class AppModel {
    enum Page {
        case main
        case settings
    }

    enum Tab: Int, CaseIterable, Identifiable {
        case general
        case voice
        case alerts
        case advanced

        var id: Int { rawValue }

        var title: String {
            switch self {
            case .general: "General"
            case .voice: "Voice"
            case .alerts: "Alerts"
            case .advanced: "Advanced"
            }
        }

        var symbol: String {
            switch self {
            case .general: "gearshape"
            case .voice: "waveform"
            case .alerts: "bell.badge"
            case .advanced: "wrench.and.screwdriver"
            }
        }
    }

    var page: Page = .main
    var tab: Tab = .general
    private(set) var presentation: MenuPresentation
    private(set) var state: MenuState?
    private(set) var login: LoginState = .unavailable
    private(set) var voices = "Loading…"
    private(set) var toolResult: String?
    private(set) var doctor: DoctorReport?
    private(set) var doctorRunning = false
    private(set) var recording = false
    private(set) var shortcut: Shortcut? = Preferences.shortcut

    var replayCount = Preferences.replayCount {
        didSet {
            Preferences.replayCount = replayCount
            render()
        }
    }

    var iconStyle = Preferences.iconStyle {
        didSet {
            Preferences.iconStyle = iconStyle
            onChange?()
        }
    }

    var dimWhenQuiet = Preferences.dimWhenQuiet {
        didSet {
            Preferences.dimWhenQuiet = dimWhenQuiet
            onChange?()
        }
    }

    @ObservationIgnored var onChange: (() -> Void)?
    @ObservationIgnored var onDismiss: (() -> Void)?
    @ObservationIgnored private let service = ServiceControl()
    @ObservationIgnored private let commandLineTool = CommandLineToolControl()
    @ObservationIgnored private let loginControl = LoginControl()
    @ObservationIgnored private let doctorControl = DoctorControl()
    @ObservationIgnored private var client = DaemonClient(port: EckoPort.resolve())
    @ObservationIgnored private var serviceState: ServiceState = .disabled
    @ObservationIgnored private var toolStatus: CommandLineTool.Status = .unavailable
    @ObservationIgnored private var lastError: MenuNotice?
    @ObservationIgnored private var link: LiveLink = .connecting
    @ObservationIgnored private var tasks: [Task<Void, Never>] = []

    init() {
        presentation = MenuPresentation(service: .disabled, state: nil, error: nil, tool: .unavailable, link: .connecting, appVersion: Places.appVersion)
        HotKey.shared.action = { [weak self] in self?.toggleMuteAll() }
        HotKey.shared.register(shortcut)
        tasks.append(Task { [weak self] in
            while !Task.isCancelled {
                await self?.refresh()
                try? await Task.sleep(for: .seconds(5))
            }
        })
        tasks.append(Task { [weak self] in
            while !Task.isCancelled {
                for await event in DaemonClient(port: EckoPort.resolve()).events() {
                    self?.receive(event)
                }
                self?.relink(.closed)
                try? await Task.sleep(for: .seconds(2))
            }
        })
    }

    var configURL: URL? {
        state?.configPath.map { URL(fileURLWithPath: $0) }.flatMap { FileManager.default.fileExists(atPath: $0.path) ? $0 : nil }
    }

    func opened() {
        page = .main
        Task {
            toolStatus = await commandLineTool.status()
            login = await loginControl.state()
            await refresh()
        }
    }

    func showSettings(_ tab: Tab? = nil) {
        if let tab { self.tab = tab }
        page = .settings
        if voices == "Loading…" || voices == "No answer" { loadVoices() }
    }

    func back() {
        stopRecording()
        page = .main
    }

    func toggle(_ id: MenuPresentation.SwitchID) {
        guard let state else { return render() }
        let change = MenuPresentation.toggle(id, in: state)
        perform(change.requests, preferences: change.preferences)
    }

    func select(_ mode: OutputMode) {
        guard let state else { return }
        perform(state.select(mode))
    }

    func snooze(_ preset: SnoozePreset) {
        guard let state else { return }
        perform(state.snooze(preset, now: Date(), calendar: .current))
    }

    func resume() {
        run(.resumeSnooze)
    }

    func run(_ action: MenuPresentation.StatusAction) {
        switch action {
        case .startEcko:
            setEcko(true)
        case .runDoctor:
            showSettings(.advanced)
            runDoctor()
        default:
            guard let state else { return }
            perform(MenuPresentation.requests(for: action, in: state))
        }
    }

    func replay() {
        guard let state else { return }
        perform(state.replay(presentation.replay.count))
    }

    func setEcko(_ on: Bool) {
        Task {
            do {
                if on {
                    try await service.enable()
                } else {
                    try await service.disable()
                }
                lastError = nil
            } catch {
                lastError = MenuNotice(error.localizedDescription, at: Date())
            }
            if on { try? await Task.sleep(for: .seconds(2)) }
            await refresh()
        }
    }

    func setLogin(_ on: Bool) {
        Task {
            let run = await loginControl.set(on)
            if run.code != 0 { lastError = MenuNotice("Could not change Launch at Login: \(run.output)", at: Date()) }
            login = await loginControl.state()
            render()
        }
    }

    func changeTool() {
        guard let action = presentation.tool.action else { return }
        let verb = action == .install ? "install" : "uninstall"
        toolResult = action == .install ? "Installing…" : "Uninstalling…"
        Task {
            let run = await commandLineTool.change(verb)
            toolStatus = await commandLineTool.status()
            let line = run.output.split(whereSeparator: \.isNewline).last.map(String.init)
            toolResult = run.code == 0 ? (line ?? "Done") : "Failed: \(line ?? "exit \(run.code)")"
            render()
        }
    }

    func runDoctor() {
        guard !doctorRunning else { return }
        doctorRunning = true
        Task {
            doctor = await doctorControl.run()
            doctorRunning = false
        }
    }

    func copyDoctorReport() {
        guard let doctor else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(doctor.output, forType: .string)
    }

    func startRecording() {
        HotKey.shared.unregister()
        recording = true
    }

    func stopRecording() {
        guard recording else { return }
        recording = false
        HotKey.shared.register(shortcut)
    }

    func record(_ event: NSEvent) {
        let modifiers = Self.modifiers(event.modifierFlags)
        switch Shortcut.record(keyCode: UInt32(event.keyCode), key: event.charactersIgnoringModifiers ?? "", modifiers: modifiers) {
        case let .set(next):
            shortcut = next
            Preferences.shortcut = next
            stopRecording()
        case .clear:
            clearShortcut()
        case .cancel:
            stopRecording()
        case .ignore:
            NSSound.beep()
        }
    }

    func clearShortcut() {
        shortcut = nil
        Preferences.shortcut = nil
        recording = false
        HotKey.shared.register(nil)
    }

    func open(_ url: URL) {
        onDismiss?()
        NSWorkspace.shared.open(url)
    }

    func openDashboard() {
        open(client.baseURL.appending(path: ""))
    }

    func showAbout() {
        onDismiss?()
        NSApp.activate()
        NSApp.orderFrontStandardAboutPanel(nil)
    }

    private func toggleMuteAll() {
        guard let state else { return }
        perform(state.toggleMuteAll())
    }

    private func loadVoices() {
        Task {
            voices = await client.voices()?.summary ?? "No answer"
        }
    }

    private func receive(_ event: StreamEvent) {
        switch event {
        case .opened: relink(.opened)
        case let .state(health): apply(DaemonOutcome(health: health))
        }
    }

    private func relink(_ event: LiveLink.Event) {
        link = link.after(event)
        render()
    }

    private func refresh() async {
        client = DaemonClient(port: EckoPort.resolve())
        serviceState = await service.state()
        let outcome = await client.health()
        link = link.after(outcome.health == nil ? .unanswered : .answered)
        apply(outcome)
    }

    private func apply(_ outcome: DaemonOutcome) {
        if let current = outcome.health {
            let next = MenuState(health: current, preferences: Preferences.load())
            Preferences.save(next.preferences)
            state = next
        } else {
            state = nil
        }
        lastError = MenuError.shown(previous: lastError, now: Date(), after: outcome)
        render()
    }

    private func perform(_ requests: [DaemonRequest], preferences: AudioPreferences? = nil) {
        guard !requests.isEmpty else { return render() }
        Task {
            let outcome = await client.perform(requests, preferences: preferences)
            if let preferences = outcome.preferences { Preferences.save(preferences) }
            if let error = outcome.error { lastError = MenuNotice("Could not change Ecko: \(error)", at: Date()) }
            await refresh()
        }
    }

    private func render() {
        presentation = MenuPresentation(
            service: EckoService(serviceState),
            state: state,
            error: lastError,
            tool: toolStatus,
            link: link,
            replayCount: replayCount,
            appVersion: Places.appVersion
        )
        onChange?()
    }

    private static func modifiers(_ flags: NSEvent.ModifierFlags) -> Set<Shortcut.Modifier> {
        var set: Set<Shortcut.Modifier> = []
        if flags.contains(.control) { set.insert(.control) }
        if flags.contains(.option) { set.insert(.option) }
        if flags.contains(.shift) { set.insert(.shift) }
        if flags.contains(.command) { set.insert(.command) }
        return set
    }
}

private extension EckoService {
    init(_ state: ServiceState) {
        switch state {
        case .enabled: self = .enabled
        case .disabled: self = .disabled
        case .notInstalled: self = .notInstalled
        }
    }
}
