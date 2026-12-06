import Foundation

public struct DaemonOutcome: Equatable, Sendable {
    public var health: Health?
    public var error: String?
    public var preferences: AudioPreferences?

    public init(health: Health? = nil, error: String? = nil, preferences: AudioPreferences? = nil) {
        self.health = health
        self.error = error
        self.preferences = preferences
    }
}

public enum DaemonProblem: Equatable, Error, Sendable {
    case unreachable
    case timedOut
    case rejected(Int, String)
    case unreadable(String)
}

public enum DaemonExchange: Equatable, Sendable {
    case success(Data)
    case problem(DaemonProblem)
}

public protocol DaemonTransport: Sendable {
    func exchange(_ request: URLRequest) async -> DaemonExchange
}

public struct MenuNotice: Equatable, Sendable {
    public var text: String
    public var at: Date

    public init(_ text: String, at: Date) {
        self.text = text
        self.at = at
    }
}

public enum MenuError {
    public static let hold: TimeInterval = 60

    public static func shown(previous: MenuNotice?, now: Date, after outcome: DaemonOutcome) -> MenuNotice? {
        guard let previous else { return nil }
        if outcome.health == nil { return previous }
        return now.timeIntervalSince(previous.at) < hold ? previous : nil
    }
}

public enum DaemonSession {
    public static let requestTimeout: TimeInterval = 5

    public static func classify(data: Data, status: Int) -> DaemonExchange {
        guard (200..<300).contains(status) else {
            return .problem(.rejected(status, String(data: data, encoding: .utf8) ?? ""))
        }
        return .success(data)
    }

    public static func classify(error: any Error) -> DaemonExchange {
        let urlError = error as? URLError
        if urlError?.code == .timedOut { return .problem(.timedOut) }
        return .problem(.unreachable)
    }

    public static func describe(_ problem: DaemonProblem, path: String) -> String {
        switch problem {
        case .unreachable: return "\(path) could not reach the daemon"
        case .timedOut: return "\(path) timed out"
        case let .rejected(status, detail): return "\(path) returned \(status) \(detail)"
        case let .unreadable(detail): return "\(path) returned unreadable data: \(detail)"
        }
    }

    public static func healthRequest(port: Int) -> URLRequest {
        URLRequest(url: baseURL(port: port).appending(path: "health"))
    }

    public static let eventsTimeout: TimeInterval = 45

    public static func eventsRequest(port: Int) -> URLRequest {
        var request = URLRequest(url: baseURL(port: port).appending(path: "events"))
        request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        request.timeoutInterval = eventsTimeout
        return request
    }

    public static func state(from event: ServerEvent) -> Health? {
        guard event.name == "state" else { return nil }
        return try? Health.decode(Data(event.data.utf8))
    }

    public static func writeRequest(port: Int, _ request: DaemonRequest) -> URLRequest {
        var urlRequest = URLRequest(url: baseURL(port: port).appending(path: String(request.path.dropFirst())))
        urlRequest.httpMethod = "POST"
        urlRequest.setValue("application/json", forHTTPHeaderField: "Content-Type")
        urlRequest.httpBody = Data(request.body.utf8)
        return urlRequest
    }

    public static func baseURL(port: Int) -> URL {
        URL(string: "http://127.0.0.1:\(port)")!
    }

    public static func readHealth(_ data: Data) -> Result<Health, DaemonProblem> {
        do {
            return .success(try Health.decode(data))
        } catch {
            return .failure(.unreadable(error.localizedDescription))
        }
    }

    public static func perform(
        _ requests: [DaemonRequest],
        preferences: AudioPreferences?,
        port: Int,
        transport: any DaemonTransport
    ) async -> DaemonOutcome {
        var applied = 0
        for request in requests {
            switch await transport.exchange(writeRequest(port: port, request)) {
            case .success:
                applied += 1
            case let .problem(problem):
                return DaemonOutcome(error: describe(problem, path: request.path))
            }
        }
        return DaemonOutcome(preferences: applied == requests.count ? preferences : nil)
    }
}
