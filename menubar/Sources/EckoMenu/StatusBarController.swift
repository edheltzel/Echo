import AppKit
import EckoMenuCore

@MainActor
final class StatusBarController: NSObject, NSMenuDelegate {
    private let statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    private let menu = NSMenu()
    private let service = ServiceControl()
    private let commandLineTool = CommandLineToolControl()
    private var toolStatus: CommandLineTool.Status = .unavailable
    private var client = DaemonClient(port: EckoPort.resolve())
    private var serviceState: ServiceState = .disabled
    private var state: MenuState?
    private var lastError: MenuNotice?
    private var pollTask: Task<Void, Never>?
    private var streamTask: Task<Void, Never>?
    private let header = StatusHeaderView()
    private var rows: [MenuPresentation.SwitchID: SwitchRowView] = [:]
    private var rowItems: [MenuPresentation.SwitchID: NSMenuItem] = [:]
    private let dashboardItem = NSMenuItem(title: "Open dashboard…", action: #selector(openDashboard), keyEquivalent: "")
    private let toolMenuItem = NSMenuItem(title: "Install Command Line Tool…", action: nil, keyEquivalent: "")

    override init() {
        super.init()
        menu.delegate = self
        menu.autoenablesItems = false
        statusItem.menu = menu
        build()
        render()
        pollTask = Task { [weak self] in
            while !Task.isCancelled {
                await self?.refresh()
                try? await Task.sleep(for: .seconds(5))
            }
        }
        streamTask = Task { [weak self] in
            while !Task.isCancelled {
                for await health in DaemonClient(port: EckoPort.resolve()).states() {
                    self?.apply(DaemonOutcome(health: health))
                }
                try? await Task.sleep(for: .seconds(2))
            }
        }
    }

    func menuWillOpen(_ menu: NSMenu) {
        Task {
            toolStatus = await commandLineTool.status()
            await refresh()
        }
    }

    func menu(_ menu: NSMenu, willHighlight item: NSMenuItem?) {
        header.needsDisplay = true
        for row in rows.values { row.needsDisplay = true }
    }

    private func refresh() async {
        client = DaemonClient(port: EckoPort.resolve())
        serviceState = await service.state()
        apply(await client.health())
    }

    private func apply(_ outcome: DaemonOutcome) {
        if let current = outcome.health {
            let next = MenuState(health: current, preferences: Preferences.load())
            Preferences.save(next.preferences)
            state = next
        } else {
            state = nil
        }
        lastError = MenuError.shown(previous: lastError, now: Date(), after: outcome)
        render()
    }

    private func build() {
        let headerItem = NSMenuItem()
        headerItem.view = header
        header.onEcko = { [weak self] on in self?.setEcko(on) }
        header.onAction = { [weak self] action in
            switch action {
            case .unmuteVoice: self?.unmuteVoice()
            }
        }
        menu.addItem(headerItem)
        menu.addItem(.separator())

        for id in MenuPresentation.SwitchID.allCases {
            if id == .snooze { menu.addItem(.separator()) }
            let row = SwitchRowView()
            row.onToggle = { [weak self] _ in self?.toggle(id) }
            let item = NSMenuItem()
            item.view = row
            rows[id] = row
            rowItems[id] = item
            menu.addItem(item)
        }

        menu.addItem(.separator())
        dashboardItem.target = self
        menu.addItem(dashboardItem)

        menu.addItem(.separator())
        toolMenuItem.target = self
        menu.addItem(toolMenuItem)
        let about = NSMenuItem(title: "About Ecko Menu", action: #selector(showAbout), keyEquivalent: "")
        about.target = self
        menu.addItem(about)
        let quit = NSMenuItem(title: "Quit Ecko Menu", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        quit.target = NSApp
        menu.addItem(quit)
    }

    private var presentation: MenuPresentation {
        MenuPresentation(service: EckoService(serviceState), state: state, error: lastError, tool: toolStatus)
    }

    private func render() {
        let presented = presentation
        header.render(presented.status, ecko: presented.ecko)
        for row in presented.switches {
            rows[row.id]?.render(row)
            rowItems[row.id]?.isEnabled = row.enabled
        }
        dashboardItem.isEnabled = presented.dashboardEnabled
        toolMenuItem.title = presented.tool.title
        toolMenuItem.toolTip = presented.tool.help
        toolMenuItem.isEnabled = presented.tool.action != nil
        toolMenuItem.action = switch presented.tool.action {
        case .install: #selector(installTool)
        case .uninstall: #selector(uninstallTool)
        case nil: nil
        }

        let image = NSImage(systemSymbolName: presented.iconQuiet ? "waveform.slash" : "waveform", accessibilityDescription: "Ecko")
        image?.isTemplate = true
        statusItem.button?.image = image
        statusItem.button?.appearsDisabled = presented.iconQuiet
        statusItem.button?.toolTip = presented.tooltip
    }

    private func toggle(_ id: MenuPresentation.SwitchID) {
        guard let state else { return render() }
        let change = MenuPresentation.toggle(id, in: state)
        perform(change.requests, preferences: change.preferences)
    }

    @objc private func installTool() {
        changeTool("install", title: "Install Command Line Tool")
    }

    @objc private func uninstallTool() {
        changeTool("uninstall", title: "Uninstall Command Line Tool")
    }

    private func changeTool(_ verb: String, title: String) {
        Task {
            let run = await commandLineTool.change(verb)
            toolStatus = await commandLineTool.status()
            render()
            let alert = NSAlert()
            alert.messageText = run.code == 0 ? "\(title): done" : "\(title) failed"
            alert.informativeText = run.output
            alert.alertStyle = run.code == 0 ? .informational : .warning
            NSApp.activate()
            alert.runModal()
        }
    }

    private func perform(_ requests: [DaemonRequest], preferences: AudioPreferences? = nil) {
        guard !requests.isEmpty else { return render() }
        Task {
            let outcome = await client.perform(requests, preferences: preferences)
            if let preferences = outcome.preferences { Preferences.save(preferences) }
            if let error = outcome.error { lastError = MenuNotice("Could not change Ecko: \(error)", at: Date()) }
            await refresh()
        }
    }

    private func unmuteVoice() {
        guard let state else { return }
        perform(state.unmuteVoice())
    }

    private func setEcko(_ on: Bool) {
        header.holdEckoSwitch()
        Task {
            do {
                if on {
                    try await service.enable()
                } else {
                    try await service.disable()
                }
                lastError = nil
            } catch {
                lastError = MenuNotice(error.localizedDescription, at: Date())
            }
            if on { try? await Task.sleep(for: .seconds(2)) }
            await refresh()
        }
    }

    @objc private func showAbout() {
        NSApp.activate()
        NSApp.orderFrontStandardAboutPanel(nil)
    }

    @objc private func openDashboard() {
        NSWorkspace.shared.open(client.baseURL.appending(path: ""))
    }
}

private extension EckoService {
    init(_ state: ServiceState) {
        switch state {
        case .enabled: self = .enabled
        case .disabled: self = .disabled
        case .notInstalled: self = .notInstalled
        }
    }
}
