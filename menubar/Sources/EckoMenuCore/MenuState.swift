import Foundation

public enum OutputMode: String, Sendable {
    case speech
    case sounds
    case silent
}

public struct AudioPreferences: Equatable, Sendable {
    public var textToSpeech: Bool
    public var feedback: Bool

    public init(textToSpeech: Bool = true, feedback: Bool = false) {
        self.textToSpeech = textToSpeech
        self.feedback = feedback
    }
}

public struct DaemonRequest: Equatable, Sendable {
    public var path: String
    public var body: String

    public init(path: String, body: String) {
        self.path = path
        self.body = body
    }
}

public struct MenuState: Equatable, Sendable {
    public var notifications: Bool
    public var audio: Bool
    public var textToSpeech: Bool
    public var feedback: Bool
    public var canToggleTextToSpeech: Bool
    public var canToggleFeedback: Bool
    public var microphone: Bool
    public var voiceMuted: Bool
    public var snoozed: Bool
    public var snoozeLabel: String?
    public var preferences: AudioPreferences
    private var mute: Health.Mute

    public init(health: Health, preferences: AudioPreferences) {
        let mode = OutputMode(rawValue: health.mode) ?? .speech
        var prefs = preferences
        switch mode {
        case .speech:
            prefs = AudioPreferences(textToSpeech: true, feedback: health.feedback?.enabled ?? false)
        case .sounds:
            prefs = AudioPreferences(textToSpeech: false, feedback: true)
        case .silent:
            if !prefs.textToSpeech && !prefs.feedback { prefs.textToSpeech = true }
        }
        self.preferences = prefs
        mute = health.mute
        notifications = health.banner?.enabled ?? true
        audio = mode != .silent
        textToSpeech = prefs.textToSpeech
        feedback = prefs.feedback
        canToggleTextToSpeech = audio && (!prefs.textToSpeech || prefs.feedback)
        canToggleFeedback = audio && (!prefs.feedback || prefs.textToSpeech)
        let scope = health.mute.scope
        microphone = !(scope == "mic" || (health.mute.muted && scope == "all"))
        snoozed = health.mute.mutedUntil != nil && (health.mute.muted || scope == "mic")
        voiceMuted = !snoozed && health.mute.muted && (scope == "tts" || scope == "all")
        snoozeLabel = snoozed ? health.muteUntilLocal.map { "Snoozed until \($0)" } ?? "Snoozed" : nil
    }

    public func toggleNotifications() -> [DaemonRequest] {
        [DaemonRequest(path: "/banner", body: "{\"enabled\":\(!notifications)}")]
    }

    public func toggleAudio() -> ([DaemonRequest], AudioPreferences) {
        if audio { return ([mode(.silent)], preferences) }
        return (apply(preferences), preferences)
    }

    public func toggleTextToSpeech() -> ([DaemonRequest], AudioPreferences) {
        guard canToggleTextToSpeech else { return ([], preferences) }
        var prefs = preferences
        prefs.textToSpeech.toggle()
        return (apply(prefs), prefs)
    }

    public func toggleFeedback() -> ([DaemonRequest], AudioPreferences) {
        guard canToggleFeedback else { return ([], preferences) }
        var prefs = preferences
        prefs.feedback.toggle()
        return (apply(prefs), prefs)
    }

    public func toggleMicrophone() -> [DaemonRequest] {
        let speakerMuted = mute.muted && (mute.scope == "tts" || mute.scope == "all")
        let until = mute.mutedUntil.map { ",\"until\":\"\($0)\"" } ?? ""
        if microphone {
            let next = speakerMuted ? "all" : "mic"
            return [DaemonRequest(path: "/mute", body: "{\"muted\":true,\"scope\":\"\(next)\"\(speakerMuted ? until : "")}")]
        }
        if speakerMuted {
            return [DaemonRequest(path: "/mute", body: "{\"muted\":true,\"scope\":\"tts\"\(until)}")]
        }
        return [DaemonRequest(path: "/mute", body: "{\"muted\":false}")]
    }

    public func unmuteVoice() -> [DaemonRequest] {
        guard voiceMuted else { return [] }
        if mute.scope == "all" {
            return [DaemonRequest(path: "/mute", body: "{\"muted\":true,\"scope\":\"mic\"}")]
        }
        return [DaemonRequest(path: "/mute", body: "{\"muted\":false}")]
    }

    public func toggleSnooze(minutes: Int = 30) -> [DaemonRequest] {
        guard snoozed else {
            return [DaemonRequest(path: "/mute", body: "{\"muted\":true,\"scope\":\"all\",\"duration_minutes\":\(minutes)}")]
        }
        if let resume = mute.resume {
            return [DaemonRequest(path: "/mute", body: "{\"muted\":true,\"scope\":\"\(resume)\"}")]
        }
        return [DaemonRequest(path: "/mute", body: "{\"muted\":false}")]
    }

    private func apply(_ prefs: AudioPreferences) -> [DaemonRequest] {
        if prefs.textToSpeech {
            return [
                DaemonRequest(path: "/feedback", body: "{\"enabled\":\(prefs.feedback)}"),
                mode(.speech),
            ]
        }
        return [mode(prefs.feedback ? .sounds : .silent)]
    }

    private func mode(_ mode: OutputMode) -> DaemonRequest {
        DaemonRequest(path: "/mode", body: "{\"mode\":\"\(mode.rawValue)\"}")
    }
}
