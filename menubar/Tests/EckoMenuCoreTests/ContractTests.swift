import Foundation
import Testing
@testable import EckoMenuCore

private let rememberedSounds = AudioPreferences(textToSpeech: false, feedback: true)

private func bodies(_ requests: [DaemonRequest]) -> [String] {
    requests.map { "\($0.path) \($0.body)" }
}

@Suite struct RealHealthFixtures {
    @Test func baselineIsSpeechWithEverythingAudible() throws {
        let state = MenuState(health: try Fixtures.health("baseline"), preferences: .init())
        #expect(state.notifications && state.audio && state.textToSpeech && !state.feedback)
        #expect(state.microphone && !state.snoozed && state.snoozeLabel == nil)
        #expect(!state.canToggleTextToSpeech && state.canToggleFeedback)
    }

    @Test func aMicMuteSilencesOnlyTheMicrophone() throws {
        let state = MenuState(health: try Fixtures.health("mute-mic"), preferences: .init())
        #expect(!state.microphone)
        #expect(state.audio && state.textToSpeech && !state.snoozed)
    }

    @Test func aSpeakerMuteLeavesTheMicrophoneOpen() throws {
        let state = MenuState(health: try Fixtures.health("mute-tts"), preferences: .init())
        #expect(state.microphone && !state.snoozed)
    }

    @Test func mutingEverythingClosesTheMicrophoneWithoutLookingLikeASnooze() throws {
        let state = MenuState(health: try Fixtures.health("mute-all"), preferences: .init())
        #expect(!state.microphone && !state.snoozed)
    }

    @Test func unmutingReturnsToTheBaseline() throws {
        let state = MenuState(health: try Fixtures.health("unmuted"), preferences: .init())
        #expect(state.microphone && !state.snoozed)
    }

    @Test func aTimedMuteIsASnoozeWithALocalDeadline() throws {
        let state = MenuState(health: try Fixtures.health("snooze"), preferences: .init())
        #expect(state.snoozed)
        #expect(state.snoozeLabel == "Snoozed until 5:34 AM")
        #expect(!state.microphone)
    }

    @Test func endingASnoozeClearsIt() throws {
        let state = MenuState(health: try Fixtures.health("resumed"), preferences: .init())
        #expect(!state.snoozed && state.microphone)
    }

    @Test func aSnoozeOverAStandingMicMuteRemembersWhatToReturnTo() throws {
        let state = MenuState(health: try Fixtures.health("snooze-over-mic"), preferences: .init())
        #expect(state.snoozed && !state.microphone)
        #expect(bodies(state.toggleSnooze()) == [#"/mute {"muted":true,"scope":"mic"}"#])
    }

    @Test func soundsModeIsTheCueWithoutSpeech() throws {
        let state = MenuState(health: try Fixtures.health("mode-sounds"), preferences: .init())
        #expect(state.audio && !state.textToSpeech && state.feedback)
        #expect(!state.canToggleFeedback && state.canToggleTextToSpeech)
    }

    @Test func silentModeTurnsAudioOffAndKeepsTheRememberedChoice() throws {
        let state = MenuState(health: try Fixtures.health("mode-silent"), preferences: rememberedSounds)
        #expect(!state.audio && !state.textToSpeech && state.feedback)
        #expect(!state.canToggleTextToSpeech && !state.canToggleFeedback)
    }

    @Test func speechModeReportsTheFeedbackSwitch() throws {
        let off = MenuState(health: try Fixtures.health("mode-speech"), preferences: .init())
        #expect(off.audio && off.textToSpeech && !off.feedback)
        let on = MenuState(health: try Fixtures.health("feedback-on"), preferences: .init())
        #expect(on.feedback && on.canToggleTextToSpeech)
    }

    @Test func bannersOffClearsNotifications() throws {
        let state = MenuState(health: try Fixtures.health("banner-off"), preferences: .init())
        #expect(!state.notifications)
        #expect(state.audio && state.textToSpeech)
    }

    @Test func silentWithBannersOffAndASnoozeShowsAllThree() throws {
        let state = MenuState(health: try Fixtures.health("silent-banner-off-snooze"), preferences: rememberedSounds)
        #expect(!state.notifications && !state.audio && state.snoozed)
        #expect(state.snoozeLabel == "Snoozed until 6:04 AM")
    }
}

@Suite struct RequestsTheDaemonAccepts {
    @Test(arguments: [
        "baseline", "mute-mic", "mute-tts", "mute-all", "unmuted",
        "snooze", "resumed", "snooze-over-mic", "mode-sounds", "mode-speech",
        "banner-off", "feedback-on", "banner-posted",
    ])
    func everyToggleIsARequestTheDaemonUnderstands(fixture: String) throws {
        let state = MenuState(health: try Fixtures.health(fixture), preferences: .init())
        let requests = state.toggleNotifications()
            + state.toggleAudio().0
            + state.toggleTextToSpeech().0
            + state.toggleFeedback().0
            + state.toggleMicrophone()
            + state.toggleSnooze()
            + OutputMode.allCases.flatMap { state.select($0) }
            + SnoozePreset.allCases.flatMap { state.snooze($0, now: Date(), calendar: .current) }
            + state.replay(3)
            + state.toggleMuteAll()
            + MenuPresentation.StatusAction.allCases.flatMap { MenuPresentation.requests(for: $0, in: state) }
        #expect(!requests.isEmpty)
        for request in requests {
            #expect(["/banner", "/mode", "/feedback", "/mute", "/replay"].contains(request.path))
            let body = try JSONSerialization.jsonObject(with: Data(request.body.utf8)) as? [String: Any]
            #expect(body != nil)
            try assertBody(request.path, body ?? [:])
        }
    }

    @Test func silentRestoresTheRememberedSoundsChoice() throws {
        let state = MenuState(health: try Fixtures.health("mode-silent"), preferences: rememberedSounds)
        let requests = state.toggleAudio().0 + state.toggleSnooze()
        #expect(bodies(requests) == [#"/mode {"mode":"sounds"}"#, #"/mute {"muted":true,"scope":"all","duration_minutes":30}"#])
    }
}

private func isoDate(_ text: String) -> Date? {
    let fractional = ISO8601DateFormatter()
    fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return fractional.date(from: text) ?? ISO8601DateFormatter().date(from: text)
}

private func assertBody(_ path: String, _ body: [String: Any]) throws {
    switch path {
    case "/banner", "/feedback":
        #expect(body["enabled"] is Bool)
        #expect(body.count == 1)
    case "/mode":
        let mode = try #require(body["mode"] as? String)
        #expect(["speech", "sounds", "silent"].contains(mode))
        #expect(body.count == 1)
    case "/mute":
        #expect(body["muted"] is Bool)
        if let scope = body["scope"] { #expect(["tts", "mic", "all"].contains(scope as? String ?? "")) }
        if body["duration_minutes"] != nil { #expect(body["duration_minutes"] is Int) }
        if let until = body["until"] { #expect(isoDate(until as? String ?? "") != nil) }
        #expect(!(body["until"] != nil && body["duration_minutes"] != nil))
    case "/replay":
        let n = try #require(body["n"] as? Int)
        #expect((1...10).contains(n))
        #expect(body.count == 1)
    default:
        Issue.record("unexpected path \(path)")
    }
}
