import Foundation

public enum CommandLineTool {
    public static let name = "ecko"
    public static let needsAdmin: Int32 = 77

    public enum Status: Equatable, Sendable {
        case installed(path: String)
        case notInstalled
        case conflict(path: String)
        case unavailable
    }

    public static func status(from output: String) -> Status {
        for line in output.split(whereSeparator: \.isNewline).map(String.init) {
            if let status = statusLine(line) { return status }
        }
        return .unavailable
    }

    private static func statusLine(_ line: String) -> Status? {
        if line.hasPrefix("installed ") {
            let rest = line.dropFirst("installed ".count)
            let path = rest.components(separatedBy: " -> ").first ?? String(rest)
            return .installed(path: path)
        }
        if line.hasPrefix("conflict ") {
            return .conflict(path: String(line.dropFirst("conflict ".count)))
        }
        if line == "not installed" { return .notInstalled }
        return nil
    }

    public static func adminScript(shim: String, verb: String) -> String {
        "do shell script \"/bin/bash \" & quoted form of \"\(appleScriptEscaped(shim))\" & \" \(verb)\" with administrator privileges"
    }

    private static func appleScriptEscaped(_ text: String) -> String {
        text.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"")
    }
}
