import Foundation

public struct VoiceList: Decodable, Equatable, Sendable {
    public var agents: [String]
    public var defaultProvider: String

    enum CodingKeys: String, CodingKey {
        case agents
        case defaultProvider = "default_provider"
    }

    public static func decode(_ data: Data) throws -> VoiceList {
        try JSONDecoder().decode(VoiceList.self, from: data)
    }

    public var summary: String {
        "\(agents.count) \(agents.count == 1 ? "voice" : "voices") · \(defaultProvider)"
    }
}

public enum IconStyle: String, CaseIterable, Sendable {
    case waveform
    case speaker
    case bell

    public var title: String {
        switch self {
        case .waveform: "Waveform"
        case .speaker: "Speaker"
        case .bell: "Bell"
        }
    }

    public func symbol(quiet: Bool) -> String {
        switch self {
        case .waveform: quiet ? "waveform.slash" : "waveform"
        case .speaker: quiet ? "speaker.slash" : "speaker.wave.2"
        case .bell: quiet ? "bell.slash" : "bell"
        }
    }
}
