import Foundation
import Testing
@testable import EckoMenuCore

private func health(
    mode: String = "speech",
    muted: Bool = false,
    scope: String = "all",
    until: String? = nil,
    resume: String? = nil,
    banner: Bool? = true,
    feedback: Bool? = false
) -> Health {
    Health(
        mode: mode,
        mute: .init(muted: muted, mutedUntil: until, scope: scope, resume: resume),
        banner: banner.map { .init(enabled: $0) },
        feedback: feedback.map { .init(enabled: $0) },
        muteUntilLocal: until == nil ? nil : "3:30 PM"
    )
}

private func bodies(_ requests: [DaemonRequest]) -> [String] {
    requests.map { "\($0.path) \($0.body)" }
}

@Suite struct HealthDecoding {
    @Test func decodesTheDaemonShape() throws {
        let json = #"{"status":"healthy","mode":"silent","mute":{"muted":true,"muted_until":"2026-07-16T15:30:00.000Z","scope":"all","resume":"mic"},"mute_until_local":"3:30 PM","banner":{"enabled":false},"feedback":{"enabled":true},"visual":null}"#
        let h = try Health.decode(Data(json.utf8))
        #expect(h.mode == "silent")
        #expect(h.mute == .init(muted: true, mutedUntil: "2026-07-16T15:30:00.000Z", scope: "all", resume: "mic"))
        #expect(h.banner?.enabled == false)
        #expect(h.feedback?.enabled == true)
        #expect(h.muteUntilLocal == "3:30 PM")
    }

    @Test func anOlderDaemonWithoutBannerOrFeedbackReadsAsDefaults() throws {
        let json = #"{"mode":"speech","mute":{"muted":false,"muted_until":null,"scope":"all"}}"#
        let state = MenuState(health: try Health.decode(Data(json.utf8)), preferences: .init())
        #expect(state.notifications)
        #expect(!state.feedback)
    }
}

@Suite struct Audio {
    @Test func speechModeShowsTheDaemonsFeedbackSetting() {
        let off = MenuState(health: health(feedback: false), preferences: .init())
        #expect(off.audio && off.textToSpeech && !off.feedback)
        let on = MenuState(health: health(feedback: true), preferences: .init())
        #expect(on.feedback)
    }

    @Test func soundsModeIsFeedbackWithoutSpeech() {
        let s = MenuState(health: health(mode: "sounds"), preferences: .init())
        #expect(s.audio && !s.textToSpeech && s.feedback)
    }

    @Test func silentModeIsAudioOffAndKeepsTheRememberedChoice() {
        let s = MenuState(health: health(mode: "silent"), preferences: .init(textToSpeech: false, feedback: true))
        #expect(!s.audio && !s.textToSpeech && s.feedback)
        #expect(!s.canToggleTextToSpeech && !s.canToggleFeedback)
    }

    @Test func theLastAudibleChoiceCannotBeUnchecked() {
        let speechOnly = MenuState(health: health(feedback: false), preferences: .init())
        #expect(!speechOnly.canToggleTextToSpeech)
        #expect(speechOnly.canToggleFeedback)
        #expect(speechOnly.toggleTextToSpeech().0.isEmpty)

        let soundsOnly = MenuState(health: health(mode: "sounds"), preferences: .init())
        #expect(!soundsOnly.canToggleFeedback)
        #expect(soundsOnly.canToggleTextToSpeech)
        #expect(soundsOnly.toggleFeedback().0.isEmpty)
    }

    @Test func feedbackOnInSpeechModeIsTheDaemonSwitch() {
        let s = MenuState(health: health(feedback: false), preferences: .init())
        let (requests, prefs) = s.toggleFeedback()
        #expect(bodies(requests) == [#"/feedback {"enabled":true}"#, #"/mode {"mode":"speech"}"#])
        #expect(prefs.feedback)
    }

    @Test func textToSpeechOffWithFeedbackGoesToSounds() {
        let s = MenuState(health: health(feedback: true), preferences: .init())
        #expect(bodies(s.toggleTextToSpeech().0) == [#"/mode {"mode":"sounds"}"#])
    }

    @Test func textToSpeechBackOnFromSoundsKeepsTheCue() {
        let s = MenuState(health: health(mode: "sounds"), preferences: .init())
        #expect(bodies(s.toggleTextToSpeech().0) == [#"/feedback {"enabled":true}"#, #"/mode {"mode":"speech"}"#])
    }

    @Test func audioOffGoesSilentAndOnRestoresTheRememberedChoice() {
        let speaking = MenuState(health: health(feedback: true), preferences: .init())
        let (off, kept) = speaking.toggleAudio()
        #expect(bodies(off) == [#"/mode {"mode":"silent"}"#])
        #expect(kept == AudioPreferences(textToSpeech: true, feedback: true))

        let silent = MenuState(health: health(mode: "silent"), preferences: kept)
        #expect(bodies(silent.toggleAudio().0) == [#"/feedback {"enabled":true}"#, #"/mode {"mode":"speech"}"#])

        let silentAfterSounds = MenuState(health: health(mode: "silent"), preferences: .init(textToSpeech: false, feedback: true))
        #expect(bodies(silentAfterSounds.toggleAudio().0) == [#"/mode {"mode":"sounds"}"#])
    }

    @Test func silentWithNothingRememberedRestoresSpeech() {
        let s = MenuState(health: health(mode: "silent"), preferences: .init(textToSpeech: false, feedback: false))
        #expect(s.textToSpeech)
        #expect(bodies(s.toggleAudio().0) == [#"/feedback {"enabled":false}"#, #"/mode {"mode":"speech"}"#])
    }
}

@Suite struct Notifications {
    @Test func sendsTheBannerSwitch() {
        let on = MenuState(health: health(banner: true), preferences: .init())
        #expect(bodies(on.toggleNotifications()) == [#"/banner {"enabled":false}"#])
        let off = MenuState(health: health(banner: false), preferences: .init())
        #expect(bodies(off.toggleNotifications()) == [#"/banner {"enabled":true}"#])
    }
}

@Suite struct Microphone {
    @Test func offFromUnmutedMutesOnlyTheMic() {
        let s = MenuState(health: health(), preferences: .init())
        #expect(bodies(s.toggleMicrophone()) == [#"/mute {"muted":true,"scope":"mic"}"#])
    }

    @Test func offWhileSpeakerMutedBecomesAllAndKeepsTheDeadline() {
        let s = MenuState(health: health(muted: true, scope: "tts", until: "2026-07-16T15:30:00.000Z"), preferences: .init())
        #expect(s.microphone)
        #expect(bodies(s.toggleMicrophone()) == [#"/mute {"muted":true,"scope":"all","until":"2026-07-16T15:30:00.000Z"}"#])
    }

    @Test func onFromMicOnlyUnmutes() {
        let s = MenuState(health: health(muted: false, scope: "mic"), preferences: .init())
        #expect(!s.microphone)
        #expect(bodies(s.toggleMicrophone()) == [#"/mute {"muted":false}"#])
    }

    @Test func onFromAllKeepsTheSpeakerMute() {
        let s = MenuState(health: health(muted: true, scope: "all"), preferences: .init())
        #expect(bodies(s.toggleMicrophone()) == [#"/mute {"muted":true,"scope":"tts"}"#])
    }
}

@Suite struct VoiceMute {
    @Test func aStandingSpeakerMuteFromTheDashboardShowsInTheMenu() {
        let s = MenuState(health: health(muted: true, scope: "tts"), preferences: .init())
        #expect(s.voiceMuted)
        #expect(bodies(s.unmuteVoice()) == [#"/mute {"muted":false}"#])
    }

    @Test func unmutingVoiceFromEverythingKeepsTheMicMuted() {
        let s = MenuState(health: health(muted: true, scope: "all"), preferences: .init())
        #expect(s.voiceMuted)
        #expect(bodies(s.unmuteVoice()) == [#"/mute {"muted":true,"scope":"mic"}"#])
    }

    @Test func aSnoozeIsNotAStandingVoiceMute() {
        let s = MenuState(health: health(muted: true, scope: "all", until: "2026-07-16T15:30:00.000Z"), preferences: .init())
        #expect(!s.voiceMuted)
    }

    @Test func micOnlyMuteLeavesTheVoiceOn() {
        let s = MenuState(health: health(muted: false, scope: "mic"), preferences: .init())
        #expect(!s.voiceMuted)
    }
}

@Suite struct Snooze {
    @Test func snoozeMutesAllForThirtyMinutes() {
        let s = MenuState(health: health(), preferences: .init())
        #expect(bodies(s.toggleSnooze()) == [#"/mute {"muted":true,"scope":"all","duration_minutes":30}"#])
    }

    @Test func resumeReturnsToTheStandingMicMute() {
        let s = MenuState(health: health(muted: true, scope: "all", until: "2026-07-16T15:30:00.000Z", resume: "mic"), preferences: .init())
        #expect(s.snoozed)
        #expect(s.snoozeLabel == "Snoozed until 3:30 PM")
        #expect(bodies(s.toggleSnooze()) == [#"/mute {"muted":true,"scope":"mic"}"#])
    }

    @Test func resumeWithNothingStandingUnmutes() {
        let s = MenuState(health: health(muted: true, scope: "all", until: "2026-07-16T15:30:00.000Z"), preferences: .init())
        #expect(bodies(s.toggleSnooze()) == [#"/mute {"muted":false}"#])
    }

    @Test func aStandingMuteIsNotASnooze() {
        let s = MenuState(health: health(muted: true, scope: "all"), preferences: .init())
        #expect(!s.snoozed)
    }
}

@Suite struct Port {
    @Test func readsTheConfiguredPortLikeTheShellHelper() {
        #expect(EckoPort.resolve(configData: Data(#"{"PORT": 4000}"#.utf8)) == 4000)
        #expect(EckoPort.resolve(configData: Data(#"{"PORT": "4001"}"#.utf8)) == 4001)
    }

    @Test func rejectsWhatTheDaemonWouldReject() {
        for bad in [#"{"PORT": "03246"}"#, #"{"PORT": 0}"#, #"{"PORT": 70000}"#, #"{"PORT": "1e4"}"#, #"{"PORT": true}"#, "not json"] {
            #expect(EckoPort.resolve(configData: Data(bad.utf8)) == EckoPort.fallback)
        }
        #expect(EckoPort.resolve(configData: nil) == EckoPort.fallback)
    }

    @Test func readsTheEchoConfigUntilTheEckoOneExists() throws {
        let home = FileManager.default.temporaryDirectory.appendingPathComponent("ecko-port-\(UUID().uuidString)").path
        defer { try? FileManager.default.removeItem(atPath: home) }
        let environment = ["HOME": home]
        #expect(EckoPort.configPath(environment: environment) == "\(home)/.config/ecko/config.json")
        try FileManager.default.createDirectory(atPath: "\(home)/.config/echo", withIntermediateDirectories: true)
        try Data(#"{"PORT": 4002}"#.utf8).write(to: URL(fileURLWithPath: "\(home)/.config/echo/config.json"))
        #expect(EckoPort.configPath(environment: environment) == "\(home)/.config/echo/config.json")
        #expect(EckoPort.resolve(environment: environment) == 4002)
        try FileManager.default.createDirectory(atPath: "\(home)/.config/ecko", withIntermediateDirectories: true)
        try Data(#"{"PORT": 4003}"#.utf8).write(to: URL(fileURLWithPath: "\(home)/.config/ecko/config.json"))
        #expect(EckoPort.resolve(environment: environment) == 4003)
    }

    @Test func honorsTheEchoConfigFileSelectorBelowTheEckoOne() {
        #expect(EckoPort.configPath(environment: ["HOME": "/h", "ECHO_CONFIG_FILE": "/old.json"]) == "/old.json")
        #expect(EckoPort.configPath(environment: ["HOME": "/h", "ECHO_CONFIG_FILE": "/old.json", "ECKO_CONFIG_FILE": "/new.json"]) == "/new.json")
    }
}
