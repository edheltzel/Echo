import AppKit
import EckoMenuCore

struct ShimRun: Sendable {
    let code: Int32
    let output: String
}

struct CommandLineToolControl: Sendable {
    var shim: String? {
        guard let url = Bundle.main.url(forResource: "cli-shim", withExtension: "sh") else { return nil }
        return url.path
    }

    func status() async -> CommandLineTool.Status {
        guard let shim else { return .unavailable }
        let run = await Self.run(shim, "status")
        return run.code == 0 ? CommandLineTool.status(from: run.output) : .unavailable
    }

    func change(_ verb: String) async -> ShimRun {
        guard let shim else { return ShimRun(code: 1, output: "This build has no command line tool. Install Ecko Menu with scripts/menubar.sh install.") }
        let run = await Self.run(shim, verb)
        guard run.code == CommandLineTool.needsAdmin else { return run }
        return await MainActor.run { Self.runAsAdmin(shim, verb) }
    }

    private static func run(_ shim: String, _ verb: String) async -> ShimRun {
        await withCheckedContinuation { continuation in
            let process = Process()
            let pipe = Pipe()
            process.executableURL = URL(fileURLWithPath: "/bin/bash")
            process.arguments = [shim, verb]
            process.standardOutput = pipe
            process.standardError = pipe
            process.terminationHandler = { finished in
                let data = pipe.fileHandleForReading.readDataToEndOfFile()
                continuation.resume(returning: ShimRun(code: finished.terminationStatus, output: String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)))
            }
            do {
                try process.run()
            } catch {
                continuation.resume(returning: ShimRun(code: 1, output: error.localizedDescription))
            }
        }
    }

    @MainActor
    private static func runAsAdmin(_ shim: String, _ verb: String) -> ShimRun {
        var error: NSDictionary?
        let result = NSAppleScript(source: CommandLineTool.adminScript(shim: shim, verb: verb))?.executeAndReturnError(&error)
        if let error {
            return ShimRun(code: 1, output: error[NSAppleScript.errorMessage] as? String ?? "The change was not made.")
        }
        return ShimRun(code: 0, output: result?.stringValue ?? "")
    }
}
