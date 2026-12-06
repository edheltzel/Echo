import Foundation

public enum EckoService: Equatable, Sendable {
    case enabled
    case disabled
    case notInstalled
}

public struct MenuPresentation: Equatable, Sendable {
    public enum SwitchID: CaseIterable, Sendable {
        case notifications
        case audio
        case textToSpeech
        case feedback
        case microphone
        case snooze
    }

    public struct Switch: Equatable, Sendable {
        public var id: SwitchID
        public var title: String
        public var help: String
        public var on: Bool
        public var enabled: Bool
        public var indented: Bool
    }

    public enum Tone: Equatable, Sendable {
        case on
        case paused
        case off
        case problem
    }

    public enum StatusAction: Equatable, Sendable {
        case unmuteVoice
    }

    public struct Status: Equatable, Sendable {
        public var text: String
        public var help: String
        public var tone: Tone
        public var action: StatusAction?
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
    public var dashboardEnabled: Bool
    public var tool: ToolItem
    public var iconQuiet: Bool

    public var tooltip: String { "Ecko: \(status.text)" }

    public init(service: EckoService, state: MenuState?, error: MenuNotice?, tool: CommandLineTool.Status) {
        status = Self.status(service: service, state: state, error: error)
        ecko = EckoSwitch(on: service == .enabled, enabled: service != .notInstalled)
        switches = Self.switches(state)
        dashboardEnabled = state != nil
        self.tool = Self.tool(tool)
        iconQuiet = service != .enabled || state.map { $0.snoozed || $0.voiceMuted || !$0.audio && !$0.notifications } ?? true
    }

    public static func toggle(_ id: SwitchID, in state: MenuState) -> Toggle {
        switch id {
        case .notifications: return Toggle(requests: state.toggleNotifications())
        case .audio: return Toggle(state.toggleAudio())
        case .textToSpeech: return Toggle(state.toggleTextToSpeech())
        case .feedback: return Toggle(state.toggleFeedback())
        case .microphone: return Toggle(requests: state.toggleMicrophone())
        case .snooze: return Toggle(requests: state.toggleSnooze())
        }
    }

    private static func status(service: EckoService, state: MenuState?, error: MenuNotice?) -> Status {
        let action: StatusAction? = state?.voiceMuted == true ? .unmuteVoice : nil
        if let error {
            let line = error.text.split(whereSeparator: \.isNewline).first.map(String.init) ?? error.text
            return Status(text: line, help: error.text, tone: .problem, action: action)
        }
        switch service {
        case .notInstalled:
            return Status(text: "Not installed. Run: cli/ecko install", help: "Ecko's LaunchAgent is not installed.", tone: .off, action: nil)
        case .disabled:
            return Status(text: "Off", help: "Ecko is turned off. Turn it on with the switch.", tone: .off, action: nil)
        case .enabled:
            break
        }
        guard let state else {
            return Status(text: "Not answering. Run: cli/ecko doctor", help: "Ecko is on but its daemon did not answer.", tone: .problem, action: nil)
        }
        if let label = state.snoozeLabel {
            return Status(text: label, help: "Everything is muted. Turn off Snooze to resume now.", tone: .paused, action: nil)
        }
        if state.voiceMuted {
            return Status(text: "Voice muted", help: "Ecko will not speak until you unmute its voice.", tone: .paused, action: action)
        }
        return Status(text: "On", help: "Ecko is running.", tone: .on, action: nil)
    }

    private static func switches(_ state: MenuState?) -> [Switch] {
        let live = state != nil
        return [
            Switch(id: .notifications, title: "Notifications", help: "macOS banners for accepted notifications", on: state?.notifications == true, enabled: live, indented: false),
            Switch(id: .audio, title: "Audio", help: "Off is silent mode: banners only, nothing audible", on: state?.audio == true, enabled: live, indented: false),
            Switch(id: .textToSpeech, title: "Text-to-speech", help: "Speak each notification. To turn off all sound, turn off Audio.", on: state?.textToSpeech == true, enabled: state?.canToggleTextToSpeech == true, indented: true),
            Switch(id: .feedback, title: "Audio feedback", help: "Play the notification sound, before speech when text-to-speech is on", on: state?.feedback == true, enabled: state?.canToggleFeedback == true, indented: true),
            Switch(id: .microphone, title: "Voice-ask microphone", help: "Lets an agent ask you a question and hear your spoken answer. This does not change macOS microphone permission.", on: state?.microphone == true, enabled: live, indented: false),
            Switch(id: .snooze, title: "Snooze 30 minutes", help: "Mute everything for 30 minutes. Turn off to resume now.", on: state?.snoozed == true, enabled: live, indented: false),
        ]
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
