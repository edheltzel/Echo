import AppKit
import EckoMenuCore

enum LoginState: Equatable {
    case unavailable
    case on
    case off
}

struct Shell: Sendable {
    static func run(_ executable: String, _ arguments: [String], environment: [String: String] = [:]) async -> ShimRun {
        await Task.detached {
            let process = Process()
            process.executableURL = URL(fileURLWithPath: executable)
            process.arguments = arguments
            process.environment = ProcessInfo.processInfo.environment.merging(environment) { $1 }
            let pipe = Pipe()
            process.standardOutput = pipe
            process.standardError = pipe
            do {
                try process.run()
            } catch {
                return ShimRun(code: -1, output: error.localizedDescription)
            }
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            process.waitUntilExit()
            return ShimRun(code: process.terminationStatus, output: String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines))
        }.value
    }
}

struct LoginControl: Sendable {
    var plistPath: String {
        "\(NSHomeDirectory())/Library/LaunchAgents/\(LoginItem.label).plist"
    }

    func state() async -> LoginState {
        guard FileManager.default.fileExists(atPath: plistPath) else { return .unavailable }
        let run = await Shell.run("/bin/launchctl", ["print-disabled", "gui/\(getuid())"])
        guard run.code == 0 else { return .unavailable }
        return LoginItem.enabled(printDisabled: run.output) ? .on : .off
    }

    func set(_ on: Bool) async -> ShimRun {
        await Shell.run("/bin/launchctl", LoginItem.arguments(enable: on, uid: getuid()))
    }
}

struct DoctorControl: Sendable {
    var cli: String? {
        guard let url = Bundle.main.url(forResource: "ecko-source", withExtension: nil),
              let source = try? String(contentsOf: url, encoding: .utf8) else { return nil }
        let path = "\(source.trimmingCharacters(in: .whitespacesAndNewlines))/cli/ecko"
        return FileManager.default.isExecutableFile(atPath: path) ? path : nil
    }

    func run() async -> DoctorReport {
        guard let cli else {
            return DoctorReport(output: "This build has no Ecko source. Install Ecko Menu with scripts/menubar.sh install.", code: 127)
        }
        let run = await Shell.run("/bin/bash", [cli, "doctor"], environment: ["NO_COLOR": "1"])
        return DoctorReport(output: run.output, code: run.code)
    }
}

enum Places {
    static var log: URL {
        URL(fileURLWithPath: "\(NSHomeDirectory())/Library/Logs/ecko.log")
    }

    static var appVersion: String? {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
    }
}
