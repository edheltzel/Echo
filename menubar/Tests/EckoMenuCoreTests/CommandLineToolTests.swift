import Testing
@testable import EckoMenuCore

@Suite struct CommandLineToolStatus {
    @Test func installedReportsTheLinkPath() {
        #expect(CommandLineTool.status(from: "installed /usr/local/bin/ecko -> /Apps/Ecko.app/Contents/Resources/bin/ecko\n") == .installed(path: "/usr/local/bin/ecko"))
    }

    @Test func notInstalledAndConflictAreRead() {
        #expect(CommandLineTool.status(from: "not installed") == .notInstalled)
        #expect(CommandLineTool.status(from: "Add ~/.local/bin to your PATH to run ecko.\nnot installed") == .notInstalled)
        #expect(CommandLineTool.status(from: "conflict /usr/local/bin/ecko") == .conflict(path: "/usr/local/bin/ecko"))
    }

    @Test func anythingElseIsUnavailable() {
        #expect(CommandLineTool.status(from: "") == .unavailable)
        #expect(CommandLineTool.status(from: "bash: no such file") == .unavailable)
    }

    @Test func theAdminScriptQuotesAPathWithQuotesAndSpaces() {
        let script = CommandLineTool.adminScript(shim: #"/Users/a b/"x"\y/cli-shim.sh"#, verb: "install")
        #expect(script == #"do shell script "/bin/bash " & quoted form of "/Users/a b/\"x\"\\y/cli-shim.sh" & " install" with administrator privileges"#)
    }
}
