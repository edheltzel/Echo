import Foundation
import Testing
@testable import EckoMenuCore

private final class ScriptedTransport: DaemonTransport, @unchecked Sendable {
    let exchanges: [DaemonExchange]
    var seen: [URLRequest] = []

    init(exchanges: [DaemonExchange]) {
        self.exchanges = exchanges
    }

    func exchange(_ request: URLRequest) async -> DaemonExchange {
        seen.append(request)
        return exchanges[seen.count - 1]
    }
}

private func body(_ request: URLRequest) -> String {
    String(data: request.httpBody ?? Data(), encoding: .utf8) ?? ""
}

@Suite struct ResponseClassification {
    @Test func aHealthyBodyIsReadable() throws {
        let data = try Fixtures.data("baseline")
        guard case let .success(health) = DaemonSession.readHealth(data) else {
            Issue.record("baseline did not decode")
            return
        }
        #expect(health.mode == "speech")
    }

    @Test func malformedJSONIsUnreadable() {
        guard case .failure(.unreadable) = DaemonSession.readHealth(Data("{not json".utf8)) else {
            Issue.record("malformed JSON decoded")
            return
        }
    }

    @Test func truncatedJSONIsUnreadable() throws {
        let data = try Fixtures.data("baseline")
        let truncated = data.prefix(data.count / 2)
        guard case .failure(.unreadable) = DaemonSession.readHealth(Data(truncated)) else {
            Issue.record("truncated JSON decoded")
            return
        }
    }

    @Test func anOlderDaemonWithoutTheNewFieldsStillDecodes() throws {
        let json = #"{"mode":"speech","mute":{"muted":false,"muted_until":null,"scope":"all"}}"#
        let health = try #require(try? result(DaemonSession.readHealth(Data(json.utf8))))
        #expect(health.banner == nil && health.feedback == nil && health.mute.resume == nil)
    }

    @Test func anUnknownModeStringDecodesAndTheMenuTreatsItAsSpeech() throws {
        let json = #"{"mode":"whisper","mute":{"muted":false,"muted_until":null,"scope":"all"},"banner":{"enabled":true}}"#
        let health = try #require(try? result(DaemonSession.readHealth(Data(json.utf8))))
        let state = MenuState(health: health, preferences: .init(textToSpeech: false, feedback: true))
        #expect(state.audio && state.textToSpeech && !state.feedback)
    }

    @Test func aServerErrorIsARejectionWithItsBody() {
        let exchange = DaemonSession.classify(data: Data(#"{"status":"error"}"#.utf8), status: 500)
        #expect(exchange == .problem(.rejected(500, #"{"status":"error"}"#)))
    }

    @Test func aBadRequestIsARejection() {
        let exchange = DaemonSession.classify(data: Data("nope".utf8), status: 400)
        #expect(exchange == .problem(.rejected(400, "nope")))
    }

    @Test func aConnectionErrorIsUnreachable() {
        let exchange = DaemonSession.classify(error: URLError(.cannotConnectToHost))
        #expect(exchange == .problem(.unreachable))
    }

    @Test func aTimeoutIsDistinctFromUnreachable() {
        let exchange = DaemonSession.classify(error: URLError(.timedOut))
        #expect(exchange == .problem(.timedOut))
        #expect(DaemonSession.describe(.timedOut, path: "/health") == "/health timed out")
    }
}

@Suite struct WriteSequencing {
    @Test func bothWritesSucceedAndThePreferenceIsKept() async throws {
        let requests = [
            DaemonRequest(path: "/feedback", body: #"{"enabled":true}"#),
            DaemonRequest(path: "/mode", body: #"{"mode":"speech"}"#),
        ]
        let transport = ScriptedTransport(exchanges: [.success(Data()), .success(Data())])
        let outcome = await DaemonSession.perform(requests, preferences: .init(textToSpeech: true, feedback: true), port: 8951, transport: transport)
        #expect(outcome.error == nil)
        #expect(outcome.preferences == AudioPreferences(textToSpeech: true, feedback: true))
        #expect(transport.seen.map(\.httpMethod) == ["POST", "POST"])
        #expect(transport.seen.map { $0.url?.path } == ["/feedback", "/mode"])
        #expect(transport.seen.map(body) == requests.map(\.body))
    }

    @Test func feedbackSucceedingThenModeFailingReportsTheFailureAndDropsThePreference() async {
        let requests = [
            DaemonRequest(path: "/feedback", body: #"{"enabled":true}"#),
            DaemonRequest(path: "/mode", body: #"{"mode":"speech"}"#),
        ]
        let transport = ScriptedTransport(exchanges: [
            .success(Data()),
            .problem(.rejected(500, "boom")),
        ])
        let outcome = await DaemonSession.perform(requests, preferences: .init(textToSpeech: true, feedback: true), port: 8951, transport: transport)
        #expect(outcome.preferences == nil)
        #expect(outcome.error == "/mode returned 500 boom")
    }

    @Test func theSecondRequestIsNeverSentAfterTheFirstFails() async {
        let requests = [
            DaemonRequest(path: "/feedback", body: #"{"enabled":true}"#),
            DaemonRequest(path: "/mode", body: #"{"mode":"speech"}"#),
        ]
        let transport = ScriptedTransport(exchanges: [.problem(.rejected(400, "nope"))])
        let outcome = await DaemonSession.perform(requests, preferences: .init(), port: 8951, transport: transport)
        #expect(transport.seen.count == 1)
        #expect(outcome.error == "/feedback returned 400 nope")
    }
}

@Suite struct ShownError {
    private let failedAt = Date(timeIntervalSince1970: 1_000_000)
    private var failure: MenuNotice { MenuNotice("Could not change Ecko: /mode timed out", at: failedAt) }

    @Test func aFailedChangeStaysVisibleWhileTheDaemonIsDown() {
        let shown = MenuError.shown(previous: failure, now: failedAt.addingTimeInterval(600), after: .init(error: "/health could not reach the daemon"))
        #expect(shown?.text == "Could not change Ecko: /mode timed out")
    }

    @Test func aRejectedChangeSurvivesTheHealthyRefreshRightAfterIt() throws {
        let shown = MenuError.shown(previous: failure, now: failedAt.addingTimeInterval(1), after: .init(health: try Fixtures.health("baseline")))
        #expect(shown?.text == "Could not change Ecko: /mode timed out")
    }

    @Test func aHealthyPollClearsTheErrorOnceItHasBeenShownLongEnough() throws {
        let shown = MenuError.shown(previous: failure, now: failedAt.addingTimeInterval(MenuError.hold), after: .init(health: try Fixtures.health("baseline")))
        #expect(shown == nil)
    }

    @Test func anUnreachableDaemonWithNoEarlierErrorShowsNothingNew() {
        let shown = MenuError.shown(previous: nil, now: failedAt, after: .init(error: "/health could not reach the daemon"))
        #expect(shown == nil)
    }
}

private func result(_ value: Result<Health, DaemonProblem>) throws -> Health {
    try value.get()
}

