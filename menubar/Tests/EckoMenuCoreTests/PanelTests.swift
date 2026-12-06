import Foundation
import Testing
@testable import EckoMenuCore

private let utc = TimeZone(identifier: "UTC")!
private let us = Locale(identifier: "en_US")

private func state(_ fixture: String, preferences: AudioPreferences = .init()) throws -> MenuState {
    MenuState(health: try Fixtures.health(fixture), preferences: preferences)
}

private func panel(
    _ fixture: String? = "baseline",
    service: EckoService = .enabled,
    error: String? = nil,
    link: LiveLink = .live,
    replayCount: Int = 1,
    appVersion: String? = nil
) throws -> MenuPresentation {
    MenuPresentation(
        service: service,
        state: try fixture.map { try state($0) },
        error: error.map { MenuNotice($0, at: Date()) },
        tool: .notInstalled,
        link: link,
        replayCount: replayCount,
        appVersion: appVersion,
        timeZone: utc,
        locale: us
    )
}

private func plain(_ text: String) -> String {
    text.replacingOccurrences(of: "\u{202F}", with: " ")
}

private func bodies(_ requests: [DaemonRequest]) -> [String] {
    requests.map { "\($0.path) \($0.body)" }
}

@Suite struct StatusCard {
    @Test func speechModeIsSpeakingAndOffersASnooze() throws {
        let s = try panel().status
        #expect(s.text == "Speaking")
        #expect(s.detail == "Reads each message aloud.")
        #expect(s.tone == .on)
        #expect(s.action == .snooze)
        #expect(s.action?.title == "Snooze 30 min")
    }

    @Test func soundsModeSaysSoundsOnly() throws {
        let s = try panel("mode-sounds").status
        #expect(s.text == "Sounds only")
        #expect(s.tone == .on)
        #expect(s.action == .snooze)
    }

    @Test func silentModeOffersToTurnSoundOn() throws {
        let s = try panel("mode-silent").status
        #expect(s.text == "Silent")
        #expect(s.detail == "Banners only.")
        #expect(s.tone == .paused)
        #expect(s.action == .turnSoundOn)
        #expect(s.action?.title == "Turn sound on")
    }

    @Test func aSpeakerMuteOffersUnmute() throws {
        let tts = try panel("mute-tts").status
        #expect(tts.text == "Voice muted")
        #expect(tts.action == .unmuteVoice)
        #expect(tts.action?.title == "Unmute")
        let all = try panel("mute-all").status
        #expect(all.text == "Muted")
        #expect(all.tone == .paused)
        #expect(all.action == .unmuteVoice)
    }

    @Test func aSnoozeShowsItsDeadlineAndOffersResume() throws {
        let s = try panel("snooze").status
        #expect(s.text == "Snoozed until 5:34 AM")
        #expect(s.tone == .paused)
        #expect(s.action == .resumeSnooze)
        #expect(s.action?.title == "Resume")
        #expect(try panel("snooze-over-mic").status.detail.contains("microphone"))
    }

    @Test func aSnoozeWinsOverSilentAndBannersOff() throws {
        #expect(try panel("silent-banner-off-snooze").status.action == .resumeSnooze)
    }

    @Test func aDaemonThatDoesNotAnswerOffersDoctor() throws {
        let s = try panel(nil).status
        #expect(s.text == "Not answering")
        #expect(s.tone == .problem)
        #expect(s.action == .runDoctor)
        #expect(s.action?.title == "Run doctor")
    }

    @Test func aStoppedServiceOffersToTurnItOn() throws {
        let s = try panel(nil, service: .disabled).status
        #expect(s.text == "Off")
        #expect(s.action == .startEcko)
        #expect(s.action?.title == "Turn on")
    }

    @Test func aMissingServiceSaysHowToInstall() throws {
        let s = try panel(nil, service: .notInstalled).status
        #expect(s.text == "Not installed")
        #expect(s.detail == "Run: cli/ecko install")
        #expect(s.action == nil)
    }

    @Test func anErrorTakesTheTitleAndKeepsTheStateAndItsAction() throws {
        let s = try panel("mute-tts", error: "Could not change Ecko: /mute timed out\nmore").status
        #expect(s.text == "Could not change Ecko: /mute timed out")
        #expect(s.detail == "Voice muted")
        #expect(s.help.contains("more"))
        #expect(s.tone == .problem)
        #expect(s.action == .unmuteVoice)
    }

    @Test func aDaemonThatAnswersWinsOverTheServiceCheck() throws {
        #expect(try panel(service: .notInstalled).status.text == "Speaking")
        #expect(try panel("mute-tts", service: .disabled).status.action == .unmuteVoice)
    }

    @Test func everyStatusHasADetailLine() throws {
        for p in [try panel(), try panel(nil), try panel(nil, service: .disabled), try panel("snooze"), try panel("mute-all")] {
            #expect(!p.status.detail.isEmpty)
            #expect(!p.status.detail.contains("\n"))
        }
    }
}

@Suite struct StatusActions {
    @Test func eachActionSendsTheMatchingMenuStateRequests() throws {
        let snoozed = try state("snooze-over-mic")
        #expect(MenuPresentation.requests(for: .resumeSnooze, in: snoozed) == snoozed.toggleSnooze())
        let muted = try state("mute-all")
        #expect(MenuPresentation.requests(for: .unmuteVoice, in: muted) == muted.unmuteVoice())
        let silent = try state("mode-silent")
        #expect(bodies(MenuPresentation.requests(for: .turnSoundOn, in: silent)) == [#"/mode {"mode":"speech"}"#])
        let speaking = try state("baseline")
        #expect(bodies(MenuPresentation.requests(for: .snooze, in: speaking)) == [#"/mute {"muted":true,"scope":"all","duration_minutes":30}"#])
    }

    @Test func serviceActionsAreNotDaemonRequests() throws {
        let s = try state("baseline")
        #expect(MenuPresentation.requests(for: .startEcko, in: s).isEmpty)
        #expect(MenuPresentation.requests(for: .runDoctor, in: s).isEmpty)
    }
}

@Suite struct SoundCard {
    @Test func theSegmentFollowsTheMode() throws {
        #expect(try panel().sound == .init(mode: .speech, enabled: true))
        #expect(try panel("mode-sounds").sound.mode == .sounds)
        #expect(try panel("mode-silent").sound.mode == .silent)
        #expect(try panel(nil).sound == .init(mode: nil, enabled: false))
    }

    @Test func pickingAModeSendsOnlyThatMode() throws {
        let s = try state("baseline")
        #expect(bodies(s.select(.sounds)) == [#"/mode {"mode":"sounds"}"#])
        #expect(bodies(s.select(.silent)) == [#"/mode {"mode":"silent"}"#])
        #expect(s.select(.speech).isEmpty)
    }

    @Test func feedbackIsTheDaemonSwitchInSpeech() throws {
        let off = try panel().switch(.feedback)
        #expect(!off.on && off.enabled)
        #expect(try panel("feedback-on").switch(.feedback).on)
    }

    @Test func feedbackIsLockedOnInSoundsAndOffInSilent() throws {
        let sounds = try panel("mode-sounds").switch(.feedback)
        #expect(sounds.on && !sounds.enabled)
        #expect(sounds.help.contains("Sounds only"))
        let silent = try panel("mode-silent").switch(.feedback)
        #expect(!silent.on && !silent.enabled)
        #expect(silent.help.contains("Silent"))
    }

    @Test func feedbackFollowsTheCanToggleRule() throws {
        for fixture in ["baseline", "mode-sounds", "mode-silent", "feedback-on"] {
            #expect(try panel(fixture).switch(.feedback).enabled == state(fixture).canToggleFeedback)
        }
    }

    @Test func theMicrophoneSwitchMirrorsTheMuteScope() throws {
        #expect(try panel().switch(.microphone).on)
        #expect(!(try panel("mute-mic").switch(.microphone).on))
        #expect(!(try panel("mute-all").switch(.microphone).on))
    }
}

@Suite struct AlertsCard {
    @Test func theBannerSwitchFollowsTheDaemon() throws {
        #expect(try panel().switch(.notifications).on)
        #expect(!(try panel("banner-off").switch(.notifications).on))
    }

    @Test func theLastBannerReadsInLocalTime() throws {
        #expect(plain(try panel("banner-posted").lastBanner) == "Sent at 2:13 PM")
    }

    @Test func theLastBannerCoversEveryOutcome() throws {
        func line(_ outcome: String?, banner: Bool = true) -> String {
            let health = Health(
                mode: "speech",
                mute: .init(muted: false, scope: "all"),
                banner: .init(enabled: banner),
                visual: outcome.map { .init(route: "osascript", outcome: $0, at: "2026-12-06T14:13:08.879Z") }
            )
            return plain(MenuPresentation(service: .enabled, state: MenuState(health: health, preferences: .init()), error: nil, tool: .notInstalled, timeZone: utc, locale: us).lastBanner)
        }
        #expect(line(nil) == "None yet")
        #expect(line("failed") == "Failed at 2:13 PM")
        #expect(line("spawn-error") == "Failed at 2:13 PM")
        #expect(line("skipped") == "Shown by the terminal at 2:13 PM")
        #expect(line("posted", banner: false) == "Banners are off")
        #expect(line("disabled") == "Banners are off")
        #expect(try panel(nil).lastBanner == "No answer")
    }
}

@Suite struct QuietCard {
    @Test func presetsSnoozeEverything() throws {
        let s = try state("baseline")
        let now = Date(timeIntervalSince1970: 1_780_000_000)
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = utc
        #expect(bodies(s.snooze(.halfHour, now: now, calendar: calendar)) == [#"/mute {"muted":true,"scope":"all","duration_minutes":30}"#])
        #expect(bodies(s.snooze(.hour, now: now, calendar: calendar)) == [#"/mute {"muted":true,"scope":"all","duration_minutes":60}"#])
        #expect(bodies(s.snooze(.twoHours, now: now, calendar: calendar)) == [#"/mute {"muted":true,"scope":"all","duration_minutes":120}"#])
    }

    @Test func tomorrowMorningIsNineTheNextLocalDay() throws {
        let s = try state("baseline")
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/New_York")!
        let lateEvening = ISO8601DateFormatter().date(from: "2026-12-06T03:30:00Z")!
        #expect(bodies(s.snooze(.tomorrowMorning, now: lateEvening, calendar: calendar)) == [#"/mute {"muted":true,"scope":"all","until":"2026-12-06T14:00:00Z"}"#])
        let morning = ISO8601DateFormatter().date(from: "2026-12-06T13:00:00Z")!
        #expect(bodies(s.snooze(.tomorrowMorning, now: morning, calendar: calendar)) == [#"/mute {"muted":true,"scope":"all","until":"2026-12-07T14:00:00Z"}"#])
    }

    @Test func presetsHaveShortTitlesAndFullHelp() {
        #expect(SnoozePreset.allCases.map(\.title) == ["30 min", "1 hour", "2 hours", "9 AM"])
        #expect(SnoozePreset.tomorrowMorning.help == "Snooze until 9 AM tomorrow")
    }

    @Test func whileSnoozedTheRowShowsTheDeadline() throws {
        #expect(try panel("snooze").quiet == .init(snoozeLabel: "Snoozed until 5:34 AM", enabled: true))
        #expect(try panel().quiet == .init(snoozeLabel: nil, enabled: true))
        #expect(try panel(nil).quiet == .init(snoozeLabel: nil, enabled: false))
    }
}

@Suite struct ReplayCard {
    private func replaying(available: Int, count: Int) -> MenuPresentation {
        let health = Health(mode: "speech", mute: .init(muted: false, scope: "all"), replay: .init(available: available, maxN: 10))
        return MenuPresentation(service: .enabled, state: MenuState(health: health, preferences: .init()), error: nil, tool: .notInstalled, replayCount: count)
    }

    @Test func nothingSpokenMeansNothingToReplay() throws {
        let r = try panel().replay
        #expect(r.text == "Nothing spoken yet")
        #expect(!r.enabled)
    }

    @Test func theButtonReplaysTheChosenCount() {
        #expect(replaying(available: 4, count: 1).replay == .init(text: "4 lines saved", buttonTitle: "Replay last line", enabled: true, count: 1))
        #expect(replaying(available: 4, count: 3).replay.buttonTitle == "Replay last 3")
        #expect(replaying(available: 2, count: 5).replay.count == 2)
        #expect(replaying(available: 1, count: 1).replay.text == "1 line saved")
    }

    @Test func replayRequestsAreClampedToTheRing() throws {
        let health = Health(mode: "speech", mute: .init(muted: false, scope: "all"), replay: .init(available: 3, maxN: 10))
        let s = MenuState(health: health, preferences: .init())
        #expect(bodies(s.replay(2)) == [#"/replay {"n":2}"#])
        #expect(bodies(s.replay(40)) == [#"/replay {"n":10}"#])
        #expect(bodies(s.replay(0)) == [#"/replay {"n":1}"#])
    }
}

@Suite struct Footer {
    @Test func theVersionComesFromTheDaemonThenTheApp() throws {
        #expect(try panel().footer.version == "Ecko 0.14.0")
        #expect(try panel(nil, appVersion: "0.15.0").footer.version == "Ecko 0.15.0")
        #expect(try panel(nil).footer.version == "Ecko")
    }

    @Test func theLinkStateIsNamed() throws {
        #expect(try panel(link: .live).footer.link == "Live")
        #expect(try panel(link: .reconnecting).footer.link == "Reconnecting…")
        #expect(try panel(link: .offline).footer.link == "Offline")
        #expect(try panel(link: .connecting).footer.link == "Connecting…")
        #expect(try panel(link: .live).footer.tone == .on)
        #expect(try panel(link: .offline).footer.tone == .problem)
    }
}

@Suite struct LiveLinkTransitions {
    @Test func theStreamDecidesLive() {
        #expect(LiveLink.connecting.after(.opened) == .live)
        #expect(LiveLink.live.after(.closed) == .reconnecting)
        #expect(LiveLink.reconnecting.after(.opened) == .live)
    }

    @Test func aSilentDaemonIsOfflineUntilItAnswersAgain() {
        #expect(LiveLink.live.after(.unanswered) == .offline)
        #expect(LiveLink.offline.after(.closed) == .offline)
        #expect(LiveLink.offline.after(.answered) == .reconnecting)
        #expect(LiveLink.live.after(.answered) == .live)
        #expect(LiveLink.connecting.after(.answered) == .connecting)
    }
}

@Suite struct MuteShortcut {
    @Test func needsACommandControlOrOptionModifier() {
        #expect(Shortcut(keyCode: 46, key: "m", modifiers: [.shift]) == nil)
        #expect(Shortcut(keyCode: 46, key: "m", modifiers: []) == nil)
        #expect(Shortcut(keyCode: 46, key: "m", modifiers: [.control, .option, .command]) != nil)
    }

    @Test func readsInMacOrder() throws {
        let s = try #require(Shortcut(keyCode: 46, key: "m", modifiers: [.command, .shift, .option, .control]))
        #expect(s.display == "⌃⌥⇧⌘M")
        #expect(s.spoken == "Control Option Shift Command M")
    }

    @Test func namesKeysWithoutAGlyph() throws {
        #expect(try #require(Shortcut(keyCode: 49, key: " ", modifiers: [.option])).display == "⌥Space")
        #expect(try #require(Shortcut(keyCode: 122, key: "\u{F704}", modifiers: [.command])).display == "⌘F1")
    }

    @Test func carbonModifiersMatchTheHotKeyAPI() throws {
        let s = try #require(Shortcut(keyCode: 46, key: "m", modifiers: [.control, .option, .command]))
        #expect(s.carbonModifiers == 0x1000 | 0x0800 | 0x0100)
    }

    @Test func roundTripsThroughStorage() throws {
        let s = try #require(Shortcut(keyCode: 46, key: "m", modifiers: [.control, .command]))
        let data = try JSONEncoder().encode(s)
        #expect(try JSONDecoder().decode(Shortcut.self, from: data) == s)
    }

    @Test func recordingKeys() throws {
        #expect(Shortcut.record(keyCode: 53, key: "\u{1B}", modifiers: []) == .cancel)
        #expect(Shortcut.record(keyCode: 51, key: "\u{7F}", modifiers: []) == .clear)
        #expect(Shortcut.record(keyCode: 46, key: "m", modifiers: [.shift]) == .ignore)
        let s = try #require(Shortcut(keyCode: 46, key: "m", modifiers: [.control, .option]))
        #expect(Shortcut.record(keyCode: 46, key: "m", modifiers: [.control, .option]) == .set(s))
    }

    @Test func theShortcutTogglesMuteEverything() throws {
        #expect(bodies(try state("baseline").toggleMuteAll()) == [#"/mute {"muted":true,"scope":"all"}"#])
        #expect(bodies(try state("mute-all").toggleMuteAll()) == [#"/mute {"muted":false}"#])
        #expect(bodies(try state("mute-tts").toggleMuteAll()) == [#"/mute {"muted":false}"#])
        #expect(bodies(try state("snooze").toggleMuteAll()) == [#"/mute {"muted":false}"#])
        #expect(bodies(try state("mute-mic").toggleMuteAll()) == [#"/mute {"muted":true,"scope":"all"}"#])
    }
}

@Suite struct LaunchAtLogin {
    private let label = "com.ecko.menu"

    @Test func enabledUnlessLaunchdListsItDisabled() {
        let output = """
        disabled services = {
        \t"com.apple.ScriptEditor.id.x" => disabled
        \t"com.ecko" => enabled
        }
        """
        #expect(LoginItem.enabled(printDisabled: output, label: label))
        #expect(!LoginItem.enabled(printDisabled: output + "\n\t\"com.ecko.menu\" => disabled", label: label))
        #expect(LoginItem.enabled(printDisabled: "\t\"com.ecko.menu\" => enabled", label: label))
    }

    @Test func readsTheOlderBooleanForm() {
        #expect(!LoginItem.enabled(printDisabled: "\t\"com.ecko.menu\" => true", label: label))
        #expect(LoginItem.enabled(printDisabled: "\t\"com.ecko.menu\" => false", label: label))
    }

    @Test func aSimilarLabelIsNotThisOne() {
        #expect(LoginItem.enabled(printDisabled: "\t\"com.ecko.menu.helper\" => disabled", label: label))
    }

    @Test func theCommandsTargetTheGuiDomain() {
        #expect(LoginItem.arguments(enable: false, label: label, uid: 501) == ["disable", "gui/501/com.ecko.menu"])
        #expect(LoginItem.arguments(enable: true, label: label, uid: 501) == ["enable", "gui/501/com.ecko.menu"])
    }
}

@Suite struct Doctor {
    @Test func aDegradedRunNamesTheFailedRows() {
        let output = """
        Ecko doctor - com.ecko on :8931

          ✓  platform       macOS 27.2.0, launchctl present
          ✗  payload        no staged daemon payload
                ↳ ecko install
          ✗  service        com.ecko not loaded
          ✓  health         daemon healthy on :8931

        Result: DEGRADED - fix the ✗ rows above, then rerun: ecko doctor
        """
        let report = DoctorReport(output: output, code: 0)
        #expect(report.failures == ["payload", "service"])
        #expect(report.summary == "Degraded: payload, service")
        #expect(!report.passed)
    }

    @Test func aReadyRunPasses() {
        let report = DoctorReport(output: "  ✓  health  ok\n\nResult: READY - Ecko is healthy", code: 0)
        #expect(report.passed)
        #expect(report.summary == "Ready")
    }

    @Test func aCrashIsReportedByExitCode() {
        let report = DoctorReport(output: "bash: cli/ecko: No such file", code: 127)
        #expect(!report.passed)
        #expect(report.summary == "Doctor did not run (exit 127)")
    }
}

@Suite struct Voices {
    @Test func summarizesThePersonasAndProvider() throws {
        let list = try VoiceList.decode(Data(#"{"agents":["architect","engineer","themis"],"default_provider":"edgetts"}"#.utf8))
        #expect(list.summary == "3 voices · edgetts")
        #expect(try VoiceList.decode(Data(#"{"agents":["a"],"default_provider":"say"}"#.utf8)).summary == "1 voice · say")
    }

    @Test func anUnexpectedBodyIsAnError() {
        #expect(throws: (any Error).self) { try VoiceList.decode(Data("{}".utf8)) }
    }
}

@Suite struct MenuBarIcon {
    @Test func eachStyleHasAQuietVariant() {
        #expect(IconStyle.waveform.symbol(quiet: false) == "waveform")
        #expect(IconStyle.waveform.symbol(quiet: true) == "waveform.slash")
        #expect(IconStyle.speaker.symbol(quiet: true) == "speaker.slash")
        #expect(IconStyle.bell.symbol(quiet: true) == "bell.slash")
        #expect(IconStyle(rawValue: "nope") == nil)
    }
}

@Suite struct CommandLineToolRow {
    @Test func theButtonNamesTheAction() throws {
        let installed = MenuPresentation(service: .enabled, state: nil, error: nil, tool: .installed(path: "/usr/local/bin/ecko")).tool
        #expect(installed.buttonTitle == "Uninstall")
        #expect(try panel().tool.buttonTitle == "Install")
    }
}
