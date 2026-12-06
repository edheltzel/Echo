import Foundation

public struct Health: Decodable, Equatable, Sendable {
    public struct Mute: Decodable, Equatable, Sendable {
        public var muted: Bool
        public var mutedUntil: String?
        public var scope: String
        public var resume: String?

        public init(muted: Bool, mutedUntil: String? = nil, scope: String, resume: String? = nil) {
            self.muted = muted
            self.mutedUntil = mutedUntil
            self.scope = scope
            self.resume = resume
        }

        enum CodingKeys: String, CodingKey {
            case muted
            case mutedUntil = "muted_until"
            case scope
            case resume
        }
    }

    public struct Banner: Decodable, Equatable, Sendable {
        public var enabled: Bool

        public init(enabled: Bool) {
            self.enabled = enabled
        }
    }

    public struct Visual: Decodable, Equatable, Sendable {
        public var route: String
        public var outcome: String
        public var at: String

        public init(route: String, outcome: String, at: String) {
            self.route = route
            self.outcome = outcome
            self.at = at
        }
    }

    public struct Replay: Decodable, Equatable, Sendable {
        public var available: Int
        public var maxN: Int

        public init(available: Int, maxN: Int) {
            self.available = available
            self.maxN = maxN
        }

        enum CodingKeys: String, CodingKey {
            case available
            case maxN = "max_n"
        }
    }

    public struct Config: Decodable, Equatable, Sendable {
        public var path: String

        public init(path: String) {
            self.path = path
        }
    }

    public var mode: String
    public var mute: Mute
    public var banner: Banner?
    public var feedback: Banner?
    public var muteUntilLocal: String?
    public var version: String?
    public var visual: Visual?
    public var replay: Replay?
    public var config: Config?
    public var activeProvider: String?

    public init(
        mode: String,
        mute: Mute,
        banner: Banner? = nil,
        feedback: Banner? = nil,
        muteUntilLocal: String? = nil,
        version: String? = nil,
        visual: Visual? = nil,
        replay: Replay? = nil,
        config: Config? = nil,
        activeProvider: String? = nil
    ) {
        self.mode = mode
        self.mute = mute
        self.banner = banner
        self.feedback = feedback
        self.muteUntilLocal = muteUntilLocal
        self.version = version
        self.visual = visual
        self.replay = replay
        self.config = config
        self.activeProvider = activeProvider
    }

    enum CodingKeys: String, CodingKey {
        case mode
        case mute
        case banner
        case feedback
        case muteUntilLocal = "mute_until_local"
        case version
        case visual
        case replay
        case config
        case activeProvider
    }

    public static func decode(_ data: Data) throws -> Health {
        try JSONDecoder().decode(Health.self, from: data)
    }
}
