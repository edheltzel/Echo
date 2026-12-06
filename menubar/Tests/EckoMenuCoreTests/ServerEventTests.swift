import Foundation
import Testing
@testable import EckoMenuCore

@Suite struct ServerEventParsing {
    private func events(_ text: String) -> [ServerEvent] {
        var parser = ServerEventParser()
        return parser.feed(Array(text.utf8))
    }

    @Test func aStateEventIsReadOnTheBlankLine() {
        #expect(events("event: state\ndata: {\"a\":1}\n") == [])
        #expect(events("event: state\ndata: {\"a\":1}\n\n") == [ServerEvent(name: "state", data: "{\"a\":1}")])
    }

    @Test func pingCommentsAndEmptyBlocksAreSkipped() {
        #expect(events(": ping\n\n\n: ping\n\n") == [])
    }

    @Test func crlfAndBareCRLineEndingsWork() {
        #expect(events("event: state\r\ndata: x\r\n\r\n") == [ServerEvent(name: "state", data: "x")])
        #expect(events("event: state\rdata: y\r\r") == [ServerEvent(name: "state", data: "y")])
    }

    @Test func multiLineDataJoinsWithNewlines() {
        #expect(events("data: a\ndata: b\n\n") == [ServerEvent(name: "message", data: "a\nb")])
    }

    @Test func anEventSplitAcrossChunksStillArrivesOnce() {
        var parser = ServerEventParser()
        let text = Array("event: state\ndata: z\n\nevent: state\ndata: w\n\n".utf8)
        var seen: [ServerEvent] = []
        for chunk in stride(from: 0, to: text.count, by: 3) {
            seen += parser.feed(text[chunk..<min(chunk + 3, text.count)])
        }
        #expect(seen == [ServerEvent(name: "state", data: "z"), ServerEvent(name: "state", data: "w")])
    }

    @Test func theEventNameResetsBetweenEvents() {
        #expect(events("event: state\ndata: a\n\ndata: b\n\n").map(\.name) == ["state", "message"])
    }

    @Test func aStateEventCarriesTheHealthBody() throws {
        let body = String(decoding: try Fixtures.data("mute-all"), as: UTF8.self).replacingOccurrences(of: "\n", with: "")
        let event = ServerEvent(name: "state", data: body)
        #expect(DaemonSession.state(from: event) == (try Fixtures.health("mute-all")))
    }

    @Test func otherEventsAndBrokenBodiesAreIgnored() throws {
        let body = String(decoding: try Fixtures.data("baseline"), as: UTF8.self).replacingOccurrences(of: "\n", with: "")
        #expect(DaemonSession.state(from: ServerEvent(name: "message", data: body)) == nil)
        #expect(DaemonSession.state(from: ServerEvent(name: "state", data: "{not json")) == nil)
    }

    @Test func theEventsRequestAsksForAStream() {
        let request = DaemonSession.eventsRequest(port: 8888)
        #expect(request.url?.absoluteString == "http://127.0.0.1:8888/events")
        #expect(request.value(forHTTPHeaderField: "Accept") == "text/event-stream")
    }
}
