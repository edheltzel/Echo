import Foundation

public enum EckoService: Equatable, Sendable {
    case enabled
    case disabled
    case notInstalled
}

public struct MenuPresentation: Equatable, Sendable {
    public enum SwitchID: CaseIterable, Sendable {
        case notifications
        case feedback
        case microphone
    }

    public struct Switch: Equatable, Sendable {
        public var id: SwitchID
        public var title: String
        public var help: String
        public var on: Bool
        public var enabled: Bool
    }

    public enum Tone: Equatable, Sendable {
        case on
        case paused
        case off
        case problem
    }

    public enum StatusAction: CaseIterable, Equatable, Sendable {
        case snooze
        case resumeSnooze
        case unmuteVoice
        case turnSoundOn
        case startEcko
        case runDoctor

        public var title: String {
            switch self {
            case .snooze: "Snooze 30 min"
            case .resumeSnooze: "Resume"
            case .unmuteVoice: "Unmute"
            case .turnSoundOn: "Turn sound on"
            case .startEcko: "Turn on"
            case .runDoctor: "Run doctor"
            }
        }
    }

    public struct Status: Equatable, Sendable {
        public var text: String
        public var detail: String
        public var help: String
        public var tone: Tone
        public var action: StatusAction?
    }

    public struct Sound: Equatable, Sendable {
        public var mode: OutputMode?
        public var enabled: Bool

        public init(mode: OutputMode?, enabled: Bool) {
            self.mode = mode
            self.enabled = enabled
        }
    }

    public struct Quiet: Equatable, Sendable {
        public var snoozeLabel: String?
        public var enabled: Bool

        public init(snoozeLabel: String?, enabled: Bool) {
            self.snoozeLabel = snoozeLabel
            self.enabled = enabled
        }
    }

    public struct Replay: Equatable, Sendable {
        public var text: String
        public var buttonTitle: String
        public var enabled: Bool
        public var count: Int

        public init(text: String, buttonTitle: String, enabled: Bool, count: Int) {
            self.text = text
            self.buttonTitle = buttonTitle
            self.enabled = enabled
            self.count = count
        }
    }

    public struct Footer: Equatable, Sendable {
        public var version: String
        public var link: String
        public var tone: Tone
    }

    public struct EckoSwitch: Equatable, Sendable {
        public var on: Bool
        public var enabled: Bool

        public init(on: Bool, enabled: Bool) {
            self.on = on
            self.enabled = enabled
        }
    }

    public enum ToolAction: Equatable, Sendable {
        case install
        case uninstall
    }

    public struct ToolItem: Equatable, Sendable {
        public var title: String
        public var help: String
        public var action: ToolAction?

        public init(title: String, help: String, action: ToolAction?) {
            self.title = title
            self.help = help
            self.action = action
        }

        public var buttonTitle: String { action == .uninstall ? "Uninstall" : "Install" }
    }

    public struct Toggle: Equatable, Sendable {
        public var requests: [DaemonRequest]
        public var preferences: AudioPreferences?

        public init(requests: [DaemonRequest], preferences: AudioPreferences? = nil) {
            self.requests = requests
            self.preferences = preferences
        }
    }

    public var status: Status
    public var ecko: EckoSwitch
    public var switches: [Switch]
    public var sound: Sound
    public var lastBanner: String
    public var quiet: Quiet
    public var replay: Replay
    public var footer: Footer
    public var dashboardEnabled: Bool
    public var tool: ToolItem
    public var iconQuiet: Bool

    public var tooltip: String { "Ecko: \(status.text)" }

    public func `switch`(_ id: SwitchID) -> Switch {
        switches.first { $0.id == id } ?? Switch(id: id, title: "", help: "", on: false, enabled: false)
    }

    public init(
        service: EckoService,
        state: MenuState?,
        error: MenuNotice?,
        tool: CommandLineTool.Status,
        link: LiveLink = .live,
        replayCount: Int = 1,
        appVersion: String? = nil,
        timeZone: TimeZone = .current,
        locale: Locale = .current
    ) {
        status = Self.status(service: service, state: state, error: error)
        ecko = EckoSwitch(on: service == .enabled, enabled: service != .notInstalled)
        switches = Self.switches(state)
        sound = Sound(mode: state?.mode, enabled: state != nil)
        lastBanner = Self.lastBanner(state, timeZone: timeZone, locale: locale)
        quiet = Quiet(snoozeLabel: state?.snoozeLabel, enabled: state != nil)
        replay = Self.replay(state, count: replayCount)
        footer = Footer(version: (state?.version ?? appVersion).map { "Ecko \($0)" } ?? "Ecko", link: link.text, tone: link.tone)
        dashboardEnabled = state != nil
        self.tool = Self.tool(tool)
        iconQuiet = state.map { $0.snoozed || $0.voiceMuted || !$0.audio && !$0.notifications } ?? true
    }

    public static func toggle(_ id: SwitchID, in state: MenuState) -> Toggle {
        switch id {
        case .notifications: return Toggle(requests: state.toggleNotifications())
        case .feedback: return Toggle(state.toggleFeedback())
        case .microphone: return Toggle(requests: state.toggleMicrophone())
        }
    }

    public static func requests(for action: StatusAction, in state: MenuState) -> [DaemonRequest] {
        switch action {
        case .snooze: state.snoozed ? [] : state.toggleSnooze()
        case .resumeSnooze: state.snoozed ? state.toggleSnooze() : []
        case .unmuteVoice: state.unmuteVoice()
        case .turnSoundOn: state.select(.speech)
        case .startEcko, .runDoctor: []
        }
    }

    private static func status(service: EckoService, state: MenuState?, error: MenuNotice?) -> Status {
        let base = baseStatus(service: service, state: state)
        guard let error else { return base }
        let line = error.text.split(whereSeparator: \.isNewline).first.map(String.init) ?? error.text
        return Status(text: line, detail: base.text, help: error.text, tone: .problem, action: base.action)
    }

    private static func baseStatus(service: EckoService, state: MenuState?) -> Status {
        guard let state else {
            switch service {
            case .notInstalled:
                return Status(text: "Not installed", detail: "Run: cli/ecko install", help: "Ecko's LaunchAgent is not installed.", tone: .off, action: nil)
            case .disabled:
                return Status(text: "Off", detail: "The service is turned off.", help: "Turn it on to hear your agents again.", tone: .off, action: .startEcko)
            case .enabled:
                return Status(text: "Not answering", detail: "No reply. Run: cli/ecko doctor", help: "Ecko is on but its daemon did not answer.", tone: .problem, action: .runDoctor)
            }
        }
        if let label = state.snoozeLabel {
            return Status(text: label, detail: snoozeDetail(state.mute.resume), help: "Everything is muted until then. Resume to hear Ecko now.", tone: .paused, action: .resumeSnooze)
        }
        if state.voiceMuted {
            if state.mute.scope == "tts" {
                return Status(text: "Voice muted", detail: "Sounds play instead of speech.", help: "Ecko will not speak until you unmute its voice.", tone: .paused, action: .unmuteVoice)
            }
            return Status(text: "Muted", detail: "No speech, sounds or microphone.", help: "Ecko is muted until you unmute it.", tone: .paused, action: .unmuteVoice)
        }
        switch state.mode {
        case .silent:
            let detail = state.notifications ? "Banners only." : "No sound and no banners."
            return Status(text: "Silent", detail: detail, help: "Silent mode makes no sound.", tone: .paused, action: .turnSoundOn)
        case .sounds:
            return Status(text: "Sounds only", detail: "A short sound per message.", help: "Sounds only mode plays a sound instead of speaking.", tone: .on, action: .snooze)
        case .speech:
            return Status(text: "Speaking", detail: "Reads each message aloud.", help: "Ecko is running.", tone: .on, action: .snooze)
        }
    }

    private static func snoozeDetail(_ resume: String?) -> String {
        switch resume {
        case "mic": "Then the microphone stays muted."
        case "tts": "Then the voice stays muted."
        case "all": "Then Ecko stays muted."
        default: "Ecko comes back on its own."
        }
    }

    private static func switches(_ state: MenuState?) -> [Switch] {
        let live = state != nil
        let feedbackHelp = switch state?.mode {
        case .sounds: "Always on in Sounds only: the sound is the message."
        case .silent: "Silent plays nothing. Pick Speak to use this."
        default: "Play the notification sound before speaking."
        }
        return [
            Switch(id: .notifications, title: "Banners", help: "A macOS banner for each message.", on: state?.notifications == true, enabled: live),
            Switch(id: .feedback, title: "Audio feedback", help: feedbackHelp, on: state.map { $0.audio && $0.feedback } ?? false, enabled: state?.canToggleFeedback == true),
            Switch(id: .microphone, title: "Voice-ask microphone", help: "Lets an agent ask you a question and hear your spoken answer. This does not change macOS microphone permission.", on: state?.microphone == true, enabled: live),
        ]
    }

    private static func lastBanner(_ state: MenuState?, timeZone: TimeZone, locale: Locale) -> String {
        guard let state else { return "No answer" }
        guard state.notifications else { return "Banners are off" }
        guard let visual = state.lastBanner else { return "None yet" }
        let time = parse(visual.at).map { at in
            var style = Date.FormatStyle(date: .omitted, time: .shortened)
            style.timeZone = timeZone
            style.locale = locale
            return " at " + at.formatted(style)
        } ?? ""
        switch visual.outcome {
        case "posted": return "Sent" + time
        case "skipped": return "Shown by the terminal" + time
        case "disabled": return "Banners are off"
        default: return "Failed" + time
        }
    }

    private static func parse(_ text: String) -> Date? {
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return fractional.date(from: text) ?? ISO8601DateFormatter().date(from: text)
    }

    private static func replay(_ state: MenuState?, count: Int) -> Replay {
        let available = state?.replayAvailable ?? 0
        guard available > 0 else {
            return Replay(text: "Nothing spoken yet", buttonTitle: "Replay last line", enabled: false, count: 1)
        }
        let n = min(max(count, 1), available, state?.replayMax ?? 10)
        return Replay(
            text: "\(available) \(available == 1 ? "line" : "lines") saved",
            buttonTitle: n == 1 ? "Replay last line" : "Replay last \(n)",
            enabled: true,
            count: n
        )
    }

    private static func tool(_ status: CommandLineTool.Status) -> ToolItem {
        let install = "Install Command Line Tool…"
        switch status {
        case let .installed(path):
            return ToolItem(title: "Uninstall Command Line Tool…", help: "Removes \(path)", action: .uninstall)
        case .notInstalled:
            return ToolItem(title: install, help: "Adds the \(CommandLineTool.name) command to your PATH", action: .install)
        case let .conflict(path):
            return ToolItem(title: install, help: "\(path) already exists and is not Ecko's. Remove it, then try again.", action: nil)
        case .unavailable:
            return ToolItem(title: install, help: "Install Ecko Menu with scripts/menubar.sh install to get the command line tool.", action: nil)
        }
    }
}

private extension MenuPresentation.Toggle {
    init(_ pair: ([DaemonRequest], AudioPreferences)) {
        self.init(requests: pair.0, preferences: pair.1)
    }
}
