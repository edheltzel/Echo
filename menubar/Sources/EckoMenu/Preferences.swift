import EckoMenuCore
import Foundation

enum Preferences {
    private static let ttsKey = "textToSpeech"
    private static let feedbackKey = "audioFeedback"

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
}
