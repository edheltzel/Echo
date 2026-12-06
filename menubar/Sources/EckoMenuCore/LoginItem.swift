import Foundation

public enum LoginItem {
    public static let label = "com.ecko.menu"

    public static func enabled(printDisabled output: String, label: String = label) -> Bool {
        let quoted = "\"\(label)\""
        for line in output.split(whereSeparator: \.isNewline) {
            let parts = line.split(separator: "=>", maxSplits: 1).map { $0.trimmingCharacters(in: .whitespaces) }
            guard parts.count == 2, parts[0] == quoted else { continue }
            return !(parts[1] == "disabled" || parts[1] == "true")
        }
        return true
    }

    public static func arguments(enable: Bool, label: String = label, uid: UInt32) -> [String] {
        [enable ? "enable" : "disable", "gui/\(uid)/\(label)"]
    }
}
