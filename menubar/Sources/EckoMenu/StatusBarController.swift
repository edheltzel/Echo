import AppKit
import EckoMenuCore
import SwiftUI

@MainActor
final class StatusBarController: NSObject {
    private let statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    private let model = AppModel()
    private lazy var panel = EckoPanel(model: model)
    private var outsideClicks: Any?
    private var spaceChanges: NSObjectProtocol?

    override init() {
        super.init()
        if let button = statusItem.button {
            button.target = self
            button.action = #selector(togglePanel)
            button.sendAction(on: [.leftMouseDown, .rightMouseDown])
            button.setAccessibilityLabel("Ecko")
        }
        model.onChange = { [weak self] in self?.renderIcon() }
        model.onDismiss = { [weak self] in self?.close() }
        panel.onClose = { [weak self] in self?.close() }
        renderIcon()
    }

    @objc private func togglePanel() {
        panel.isVisible ? close() : open()
    }

    private func open() {
        guard let button = statusItem.button, let window = button.window else { return }
        model.opened()
        panel.show(below: window.convertToScreen(button.convert(button.bounds, to: nil)))
        button.highlight(true)
        outsideClicks = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .otherMouseDown]) { [weak self] _ in
            MainActor.assumeIsolated { self?.close() }
        }
        spaceChanges = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.activeSpaceDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.close() }
        }
    }

    private func close() {
        model.stopRecording()
        panel.orderOut(nil)
        statusItem.button?.highlight(false)
        if let outsideClicks { NSEvent.removeMonitor(outsideClicks) }
        if let spaceChanges { NSWorkspace.shared.notificationCenter.removeObserver(spaceChanges) }
        outsideClicks = nil
        spaceChanges = nil
    }

    private func renderIcon() {
        let presented = model.presentation
        let quiet = presented.iconQuiet
        let image = NSImage(systemSymbolName: model.iconStyle.symbol(quiet: quiet), accessibilityDescription: "Ecko")
        image?.isTemplate = true
        statusItem.button?.image = image
        statusItem.button?.appearsDisabled = quiet && model.dimWhenQuiet
        statusItem.button?.toolTip = presented.tooltip
        statusItem.button?.setAccessibilityValue(presented.status.text)
    }
}

@MainActor
final class EckoPanel: NSPanel {
    var onClose: (() -> Void)?
    private let model: AppModel

    init(model: AppModel) {
        self.model = model
        super.init(contentRect: NSRect(x: 0, y: 0, width: Metrics.width, height: Metrics.height), styleMask: [.nonactivatingPanel, .borderless, .fullSizeContentView], backing: .buffered, defer: true)
        isFloatingPanel = true
        level = .statusBar
        hidesOnDeactivate = false
        isMovable = false
        isReleasedWhenClosed = false
        backgroundColor = .clear
        isOpaque = false
        hasShadow = true
        animationBehavior = .utilityWindow
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient, .ignoresCycle]
        setAccessibilityLabel("Ecko")

        let background = NSVisualEffectView(frame: NSRect(x: 0, y: 0, width: Metrics.width, height: Metrics.height))
        background.material = .menu
        background.blendingMode = .behindWindow
        background.state = .active
        background.wantsLayer = true
        background.layer?.cornerRadius = 12
        background.layer?.masksToBounds = true
        let host = NSHostingView(rootView: PanelView(model: model))
        host.frame = background.bounds
        host.autoresizingMask = [.width, .height]
        background.addSubview(host)
        contentView = background
    }

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }

    func show(below anchor: NSRect) {
        let screen = NSScreen.screens.first { $0.frame.intersects(anchor) } ?? NSScreen.main
        let visible = screen?.visibleFrame ?? anchor
        var x = anchor.midX - Metrics.width / 2
        x = min(max(x, visible.minX + 8), visible.maxX - Metrics.width - 8)
        setFrame(NSRect(x: x, y: anchor.minY - Metrics.height - 6, width: Metrics.width, height: Metrics.height), display: false)
        makeKeyAndOrderFront(nil)
        invalidateShadow()
    }

    override func sendEvent(_ event: NSEvent) {
        if event.type == .keyDown {
            if model.recording {
                model.record(event)
                return
            }
            if command(event) { return }
        }
        super.sendEvent(event)
    }

    override func cancelOperation(_ sender: Any?) {
        if model.page == .settings {
            model.back()
        } else {
            onClose?()
        }
    }

    private func command(_ event: NSEvent) -> Bool {
        let flags = event.modifierFlags.intersection([.command, .control, .option, .shift])
        if flags.isEmpty, event.keyCode == 53 {
            cancelOperation(nil)
            return true
        }
        guard flags == .command, let key = event.charactersIgnoringModifiers else { return false }
        switch key {
        case ",": model.showSettings()
        case "[": model.back()
        case "w": onClose?()
        case "q": NSApp.terminate(nil)
        case "1", "2", "3", "4":
            guard let n = Int(key), let tab = AppModel.Tab(rawValue: n - 1) else { return false }
            model.showSettings(tab)
        default:
            return false
        }
        return true
    }
}
