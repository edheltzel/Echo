import EckoMenuCore
import Foundation

enum Preferences {
    private static let ttsKey = "textToSpeech"
    private static let feedbackKey = "audioFeedback"
    private static let replayKey = "replayCount"
    private static let iconKey = "iconStyle"
    private static let dimKey = "dimWhenQuiet"
    private static let shortcutKey = "muteShortcut"

    static func load() -> AudioPreferences {
        let defaults = UserDefaults.standard
        return AudioPreferences(
            textToSpeech: defaults.object(forKey: ttsKey) as? Bool ?? true,
            feedback: defaults.object(forKey: feedbackKey) as? Bool ?? true
        )
    }

    static func save(_ preferences: AudioPreferences) {
        let defaults = UserDefaults.standard
        defaults.set(preferences.textToSpeech, forKey: ttsKey)
        defaults.set(preferences.feedback, forKey: feedbackKey)
    }

    static var replayCount: Int {
        get { max(1, UserDefaults.standard.object(forKey: replayKey) as? Int ?? 1) }
        set { UserDefaults.standard.set(newValue, forKey: replayKey) }
    }

    static var iconStyle: IconStyle {
        get { UserDefaults.standard.string(forKey: iconKey).flatMap(IconStyle.init(rawValue:)) ?? .waveform }
        set { UserDefaults.standard.set(newValue.rawValue, forKey: iconKey) }
    }

    static var dimWhenQuiet: Bool {
        get { UserDefaults.standard.object(forKey: dimKey) as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: dimKey) }
    }

    static var shortcut: Shortcut? {
        get { UserDefaults.standard.data(forKey: shortcutKey).flatMap { try? JSONDecoder().decode(Shortcut.self, from: $0) } }
        set {
            if let newValue, let data = try? JSONEncoder().encode(newValue) {
                UserDefaults.standard.set(data, forKey: shortcutKey)
            } else {
                UserDefaults.standard.removeObject(forKey: shortcutKey)
            }
        }
    }
}
