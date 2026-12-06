import EckoMenuCore
import Foundation

struct DaemonError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

struct URLSessionTransport: DaemonTransport {
    func exchange(_ request: URLRequest) async -> DaemonExchange {
        do {
            let (data, response) = try await URLSessionTransport.session.data(for: request)
            return DaemonSession.classify(data: data, status: (response as? HTTPURLResponse)?.statusCode ?? 0)
        } catch {
            return DaemonSession.classify(error: error)
        }
    }

    private static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = DaemonSession.requestTimeout
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        return URLSession(configuration: config)
    }()
}

struct DaemonClient: Sendable {
    let port: Int
    var transport: any DaemonTransport = URLSessionTransport()

    var baseURL: URL { DaemonSession.baseURL(port: port) }

    func health() async -> DaemonOutcome {
        switch await transport.exchange(DaemonSession.healthRequest(port: port)) {
        case let .success(data):
            switch DaemonSession.readHealth(data) {
            case let .success(health): return DaemonOutcome(health: health)
            case let .failure(problem): return DaemonOutcome(error: DaemonSession.describe(problem, path: "/health"))
            }
        case let .problem(problem):
            return DaemonOutcome(error: DaemonSession.describe(problem, path: "/health"))
        }
    }

    func states() -> AsyncStream<Health> {
        let request = DaemonSession.eventsRequest(port: port)
        return AsyncStream { continuation in
            let task = Task {
                defer { continuation.finish() }
                guard let (bytes, response) = try? await DaemonClient.streamSession.bytes(for: request),
                      (response as? HTTPURLResponse)?.statusCode == 200 else { return }
                var parser = ServerEventParser()
                do {
                    for try await byte in bytes {
                        if let event = parser.feed(byte), let health = DaemonSession.state(from: event) {
                            continuation.yield(health)
                        }
                    }
                } catch {}
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    private static let streamSession: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = DaemonSession.eventsTimeout
        config.timeoutIntervalForResource = .infinity
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        return URLSession(configuration: config)
    }()

    func perform(_ requests: [DaemonRequest], preferences: AudioPreferences?) async -> DaemonOutcome {
        await DaemonSession.perform(requests, preferences: preferences, port: port, transport: transport)
    }
}
