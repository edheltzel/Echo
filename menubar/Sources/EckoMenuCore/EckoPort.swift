import Foundation

public enum EckoPort {
    public static let fallback = 3246

    public static func configPath(environment: [String: String] = ProcessInfo.processInfo.environment) -> String {
        for key in ["ECKO_CONFIG_FILE", "ECHO_CONFIG_FILE"] {
            if let path = environment[key], !path.isEmpty { return path }
        }
        let home = environment["HOME"] ?? NSHomeDirectory()
        let current = "\(home)/.config/ecko/config.json"
        let legacy = "\(home)/.config/echo/config.json"
        let files = FileManager.default
        return !files.fileExists(atPath: current) && files.fileExists(atPath: legacy) ? legacy : current
    }

    public static func resolve(configData: Data?) -> Int {
        guard let data = configData,
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let raw = object["PORT"] else { return fallback }
        let text: String
        if let string = raw as? String {
            text = string
        } else if let number = raw as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() {
            text = number.stringValue
        } else {
            return fallback
        }
        guard !text.isEmpty, !text.hasPrefix("0"), text.allSatisfy(\.isASCIIDigit),
              let port = Int(text), (1...65535).contains(port) else { return fallback }
        return port
    }

    public static func resolve(environment: [String: String] = ProcessInfo.processInfo.environment) -> Int {
        resolve(configData: FileManager.default.contents(atPath: configPath(environment: environment)))
    }
}

private extension Character {
    var isASCIIDigit: Bool { isASCII && isNumber }
}
