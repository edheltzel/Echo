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

    public var mode: String
    public var mute: Mute
    public var banner: Banner?
    public var feedback: Banner?
    public var muteUntilLocal: String?

    public init(mode: String, mute: Mute, banner: Banner? = nil, feedback: Banner? = nil, muteUntilLocal: String? = nil) {
        self.mode = mode
        self.mute = mute
        self.banner = banner
        self.feedback = feedback
        self.muteUntilLocal = muteUntilLocal
    }

    enum CodingKeys: String, CodingKey {
        case mode
        case mute
        case banner
        case feedback
        case muteUntilLocal = "mute_until_local"
    }

    public static func decode(_ data: Data) throws -> Health {
        try JSONDecoder().decode(Health.self, from: data)
    }
}
