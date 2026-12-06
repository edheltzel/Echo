import Foundation

public struct DoctorReport: Equatable, Sendable {
    public var output: String
    public var failures: [String]
    public var verdict: String?
    public var code: Int32

    public init(output: String, code: Int32) {
        self.output = output
        self.code = code
        let lines = output.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }
        failures = lines.compactMap { line in
            guard line.hasPrefix("✗") else { return nil }
            return line.dropFirst().split(separator: " ").first.map(String.init)
        }
        verdict = lines.last { $0.hasPrefix("Result:") }
            .flatMap { $0.dropFirst("Result:".count).split(separator: " ").first.map(String.init) }
    }

    public var passed: Bool { verdict == "READY" && failures.isEmpty }

    public var summary: String {
        guard let verdict else { return "Doctor did not run (exit \(code))" }
        if passed { return "Ready" }
        let word = verdict.prefix(1).uppercased() + verdict.dropFirst().lowercased()
        return failures.isEmpty ? word : "\(word): \(failures.joined(separator: ", "))"
    }
}
