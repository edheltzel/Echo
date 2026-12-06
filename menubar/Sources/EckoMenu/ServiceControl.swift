import Foundation

enum ServiceState: Equatable {
    case enabled
    case disabled
    case notInstalled
}

struct ServiceControl: Sendable {
    static let label = "com.ecko"

    var plistPath: String {
        "\(NSHomeDirectory())/Library/LaunchAgents/\(Self.label).plist"
    }

    func state() async -> ServiceState {
        guard FileManager.default.fileExists(atPath: plistPath) else { return .notInstalled }
        let result = await Self.launchctl(["print", "gui/\(getuid())/\(Self.label)"])
        return result.status == 0 ? .enabled : .disabled
    }

    func enable() async throws {
        try await run(["load", plistPath])
    }

    func disable() async throws {
        try await run(["unload", plistPath])
    }

    private func run(_ arguments: [String]) async throws {
        let result = await Self.launchctl(arguments)
        guard result.status == 0 else {
            throw DaemonError(message: "launchctl \(arguments.first ?? "") failed: \(result.output)")
        }
    }

    private static func launchctl(_ arguments: [String]) async -> (status: Int32, output: String) {
        await Task.detached {
            let process = Process()
            process.executableURL = URL(fileURLWithPath: "/bin/launchctl")
            process.arguments = arguments
            let pipe = Pipe()
            process.standardOutput = pipe
            process.standardError = pipe
            do {
                try process.run()
            } catch {
                return (Int32(-1), error.localizedDescription)
            }
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            process.waitUntilExit()
            let output = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            return (process.terminationStatus, output)
        }.value
    }
}
