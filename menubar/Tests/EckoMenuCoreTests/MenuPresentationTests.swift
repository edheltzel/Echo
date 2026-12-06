import Foundation
import Testing
@testable import EckoMenuCore

private func present(
    _ fixture: String? = "baseline",
    service: EckoService = .enabled,
    error: String? = nil,
    tool: CommandLineTool.Status = .notInstalled
) throws -> MenuPresentation {
    let state = try fixture.map { MenuState(health: try Fixtures.health($0), preferences: .init()) }
    return MenuPresentation(
        service: service,
        state: state,
        error: error.map { MenuNotice($0, at: Date()) },
        tool: tool
    )
}

@Suite struct StableLayout {
    @Test func everyStateShowsTheSameSwitchesInTheSameOrder() throws {
        let all: [MenuPresentation] = [
            try present(),
            try present(nil),
            try present(nil, service: .disabled),
            try present(nil, service: .notInstalled),
            try present("snooze"),
            try present("mute-tts"),
            try present("mode-silent"),
            try present(error: "Could not change Ecko: /mode timed out"),
        ]
        for presentation in all {
            #expect(presentation.switches.map(\.id) == MenuPresentation.SwitchID.allCases)
        }
    }

    @Test func switchTitlesNeverChangeWithState() throws {
        let titles = try present().switches.map(\.title)
        #expect(try present("snooze").switches.map(\.title) == titles)
        #expect(try present(nil).switches.map(\.title) == titles)
    }

    @Test func theStatusIsOneLine() throws {
        let long = String(repeating: "x", count: 400) + "\nsecond line"
        let status = try present(error: long).status
        #expect(!status.text.contains("\n"))
        #expect(status.help.contains("second line"))
    }
}

@Suite struct Status {
    @Test func aHealthyEckoIsOn() throws {
        let p = try present()
        #expect(p.status.text == "On")
        #expect(p.status.tone == .on)
        #expect(p.status.action == nil)
    }

    @Test func snoozingShowsTheDeadlineInPlace() throws {
        let p = try present("snooze")
        #expect(p.status.text.hasPrefix("Snoozed"))
        #expect(p.status.tone == .paused)
        #expect(p.switches.first { $0.id == .snooze }?.on == true)
    }

    @Test func aMutedVoiceOffersUnmuteInTheStatusLine() throws {
        let p = try present("mute-tts")
        #expect(p.status.text == "Voice muted")
        #expect(p.status.tone == .paused)
        #expect(p.status.action == .unmuteVoice)
    }

    @Test func aSnoozeIsNotAlsoAVoiceMute() throws {
        #expect(try present("snooze").status.action == nil)
    }

    @Test func anEnabledEckoThatDoesNotAnswerSaysHowToCheck() throws {
        let p = try present(nil)
        #expect(p.status.text == "Not answering. Run: cli/ecko doctor")
        #expect(p.status.tone == .problem)
    }

    @Test func aDisabledEckoIsOff() throws {
        let p = try present(nil, service: .disabled)
        #expect(p.status.text == "Off")
        #expect(p.status.tone == .off)
    }

    @Test func aMissingEckoSaysHowToInstall() throws {
        let p = try present(nil, service: .notInstalled)
        #expect(p.status.text == "Not installed. Run: cli/ecko install")
        #expect(p.status.tone == .off)
    }

    @Test func theLastErrorWinsTheStatusLine() throws {
        let p = try present("mute-tts", error: "Could not change Ecko: /mute timed out")
        #expect(p.status.text == "Could not change Ecko: /mute timed out")
        #expect(p.status.tone == .problem)
        #expect(p.status.action == .unmuteVoice)
    }
}

@Suite struct Switches {
    private func row(_ p: MenuPresentation, _ id: MenuPresentation.SwitchID) -> MenuPresentation.Switch {
        p.switches.first { $0.id == id }!
    }

    @Test func switchesMirrorTheMenuState() throws {
        let p = try present("mute-mic")
        let state = MenuState(health: try Fixtures.health("mute-mic"), preferences: .init())
        #expect(row(p, .notifications).on == state.notifications)
        #expect(row(p, .audio).on == state.audio)
        #expect(row(p, .textToSpeech).on == state.textToSpeech)
        #expect(row(p, .feedback).on == state.feedback)
        #expect(row(p, .microphone).on == state.microphone)
        #expect(row(p, .snooze).on == state.snoozed)
    }

    @Test func dependentAudioSwitchesFollowTheCanToggleRules() throws {
        for fixture in ["baseline", "mode-sounds", "mode-silent", "feedback-on"] {
            let p = try present(fixture)
            let state = MenuState(health: try Fixtures.health(fixture), preferences: .init())
            #expect(row(p, .textToSpeech).enabled == state.canToggleTextToSpeech)
            #expect(row(p, .feedback).enabled == state.canToggleFeedback)
            #expect(row(p, .textToSpeech).indented && row(p, .feedback).indented)
        }
    }

    @Test func withoutADaemonEverySwitchIsOffAndDisabled() throws {
        let p = try present(nil)
        #expect(p.switches.allSatisfy { !$0.on && !$0.enabled })
        #expect(!p.dashboardEnabled)
    }

    @Test func everySwitchExplainsItself() throws {
        #expect(try present().switches.allSatisfy { !$0.help.isEmpty })
    }

    @Test func theEckoSwitchFollowsTheService() throws {
        #expect(try present(service: .enabled).ecko == .init(on: true, enabled: true))
        #expect(try present(nil, service: .disabled).ecko == .init(on: false, enabled: true))
        #expect(try present(nil, service: .notInstalled).ecko == .init(on: false, enabled: false))
    }
}

@Suite struct Toggling {
    private func state(_ fixture: String) throws -> MenuState {
        MenuState(health: try Fixtures.health(fixture), preferences: .init())
    }

    @Test func eachSwitchSendsWhatTheMenuStateDescribes() throws {
        let s = try state("feedback-on")
        #expect(MenuPresentation.toggle(.notifications, in: s) == .init(requests: s.toggleNotifications()))
        let audio = s.toggleAudio()
        #expect(MenuPresentation.toggle(.audio, in: s) == .init(requests: audio.0, preferences: audio.1))
        let speech = s.toggleTextToSpeech()
        #expect(MenuPresentation.toggle(.textToSpeech, in: s) == .init(requests: speech.0, preferences: speech.1))
        let feedback = s.toggleFeedback()
        #expect(MenuPresentation.toggle(.feedback, in: s) == .init(requests: feedback.0, preferences: feedback.1))
        #expect(MenuPresentation.toggle(.microphone, in: s) == .init(requests: s.toggleMicrophone()))
        #expect(MenuPresentation.toggle(.snooze, in: s) == .init(requests: s.toggleSnooze()))
    }

    @Test func snoozingOffResumes() throws {
        let s = try state("snooze-over-mic")
        #expect(MenuPresentation.toggle(.snooze, in: s).requests == s.toggleSnooze())
        #expect(MenuPresentation.toggle(.snooze, in: s).requests.first?.body.contains("duration_minutes") == false)
    }
}

@Suite struct CommandLineToolItem {
    @Test func installedOffersUninstall() throws {
        let item = try present(tool: .installed(path: "/usr/local/bin/ecko")).tool
        #expect(item == .init(title: "Uninstall Command Line Tool…", help: "Removes /usr/local/bin/ecko", action: .uninstall))
    }

    @Test func missingOffersInstall() throws {
        let item = try present(tool: .notInstalled).tool
        #expect(item == .init(title: "Install Command Line Tool…", help: "Adds the ecko command to your PATH", action: .install))
    }

    @Test func aConflictOrNoShimIsDisabledWithTheReason() throws {
        let conflict = try present(tool: .conflict(path: "/usr/local/bin/ecko")).tool
        #expect(conflict.action == nil && conflict.title == "Install Command Line Tool…")
        #expect(conflict.help.contains("is not Ecko's"))
        let unavailable = try present(tool: .unavailable).tool
        #expect(unavailable.action == nil && unavailable.help.contains("scripts/menubar.sh install"))
    }
}

@Suite struct Icon {
    @Test func theIconIsQuietWhenNothingWillReachYou() throws {
        #expect(!(try present().iconQuiet))
        #expect(try present("snooze").iconQuiet)
        #expect(try present("mute-tts").iconQuiet)
        #expect(try present(nil).iconQuiet)
        #expect(try present(nil, service: .disabled).iconQuiet)
        #expect(try present("silent-banner-off-snooze").iconQuiet)
        #expect(try present("baseline", service: .disabled).iconQuiet)
    }

    @Test func theTooltipCarriesTheStatus() throws {
        #expect(try present("mute-tts").tooltip == "Ecko: Voice muted")
    }
}
