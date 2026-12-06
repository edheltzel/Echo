import AppKit
import EckoMenuCore

enum MenuMetrics {
    static let width: CGFloat = 300
    static let leading: CGFloat = 14
    static let trailing: CGFloat = 14
    static let indent: CGFloat = 14
    static let rowHeight: CGFloat = 24
    static let headerHeight: CGFloat = 46
}

enum MenuKeys {
    static func activates(_ event: NSEvent) -> Bool {
        ["\r", "\u{3}", " "].contains(event.charactersIgnoringModifiers ?? "")
    }
}

@MainActor
final class SwitchRowView: NSView {
    private let label = NSTextField(labelWithString: "")
    private let control = NSSwitch()
    private var indented = false
    var onToggle: ((Bool) -> Void)?

    init() {
        super.init(frame: NSRect(x: 0, y: 0, width: MenuMetrics.width, height: MenuMetrics.rowHeight))
        autoresizingMask = [.width]
        label.font = .menuFont(ofSize: 0)
        label.lineBreakMode = .byTruncatingTail
        label.cell?.setAccessibilityElement(false)
        control.controlSize = .mini
        control.target = self
        control.action = #selector(switched)
        addSubview(label)
        addSubview(control)
        setAccessibilityElement(false)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    func render(_ row: MenuPresentation.Switch) {
        label.stringValue = row.title
        label.textColor = row.enabled ? .labelColor : .disabledControlTextColor
        control.state = row.on ? .on : .off
        control.isEnabled = row.enabled
        control.setAccessibilityLabel(row.title)
        control.setAccessibilityHelp(row.help)
        toolTip = row.help
        indented = row.indented
        needsLayout = true
    }

    var isOn: Bool { control.state == .on }

    func flip() {
        guard control.isEnabled else { return }
        control.state = isOn ? .off : .on
        switched()
    }

    @objc private func switched() {
        onToggle?(isOn)
    }

    override func layout() {
        super.layout()
        let size = control.fittingSize
        let x = bounds.width - MenuMetrics.trailing - size.width
        control.frame = NSRect(x: x, y: (bounds.height - size.height) / 2, width: size.width, height: size.height)
        let start = MenuMetrics.leading + (indented ? MenuMetrics.indent : 0)
        let height = label.fittingSize.height
        label.frame = NSRect(x: start, y: (bounds.height - height) / 2, width: max(0, x - 8 - start), height: height)
    }

    override var acceptsFirstResponder: Bool { true }

    override func keyDown(with event: NSEvent) {
        guard enclosingMenuItem?.isHighlighted == true, MenuKeys.activates(event) else { return super.keyDown(with: event) }
        flip()
    }

    override func mouseUp(with event: NSEvent) {
        guard bounds.contains(convert(event.locationInWindow, from: nil)) else { return }
        flip()
    }

    override func draw(_ dirtyRect: NSRect) {
        guard enclosingMenuItem?.isHighlighted == true, control.isEnabled else { return }
        NSColor.quaternaryLabelColor.setFill()
        NSBezierPath(roundedRect: bounds.insetBy(dx: 5, dy: 0), xRadius: 5, yRadius: 5).fill()
    }
}

@MainActor
final class StatusHeaderView: NSView {
    private let title = NSTextField(labelWithString: "Ecko")
    private let eckoSwitch = NSSwitch()
    private let dot = NSImageView()
    private let status = NSTextField(labelWithString: "")
    private let actionButton = NSButton(title: "Unmute", target: nil, action: nil)
    var onEcko: ((Bool) -> Void)?
    var onAction: ((MenuPresentation.StatusAction) -> Void)?
    private var action: MenuPresentation.StatusAction?

    override init(frame: NSRect) {
        super.init(frame: NSRect(x: 0, y: 0, width: MenuMetrics.width, height: MenuMetrics.headerHeight))
        autoresizingMask = [.width]
        title.font = .boldSystemFont(ofSize: NSFont.systemFontSize)
        title.cell?.setAccessibilityElement(false)
        eckoSwitch.controlSize = .small
        eckoSwitch.target = self
        eckoSwitch.action = #selector(eckoSwitched)
        eckoSwitch.setAccessibilityLabel("Ecko")
        eckoSwitch.setAccessibilityHelp("Turns Ecko's background service on or off")
        eckoSwitch.toolTip = "Turn Ecko on or off"
        dot.image = NSImage(systemSymbolName: "circle.fill", accessibilityDescription: nil)?
            .withSymbolConfiguration(.init(pointSize: 7, weight: .regular))
        dot.cell?.setAccessibilityElement(false)
        status.font = .systemFont(ofSize: NSFont.smallSystemFontSize)
        status.textColor = .secondaryLabelColor
        status.lineBreakMode = .byTruncatingTail
        status.cell?.truncatesLastVisibleLine = true
        status.maximumNumberOfLines = 1
        actionButton.bezelStyle = .push
        actionButton.controlSize = .mini
        actionButton.font = .systemFont(ofSize: NSFont.systemFontSize(for: .mini))
        actionButton.target = self
        actionButton.action = #selector(actionPressed)
        actionButton.setAccessibilityLabel("Unmute voice")
        for view in [title, eckoSwitch, dot, status, actionButton] { addSubview(view) }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    func render(_ presented: MenuPresentation.Status, ecko: MenuPresentation.EckoSwitch) {
        eckoSwitch.state = ecko.on ? .on : .off
        eckoSwitch.isEnabled = ecko.enabled
        status.stringValue = presented.text
        status.toolTip = presented.help
        status.setAccessibilityLabel("Status: \(presented.help == presented.text ? presented.text : "\(presented.text). \(presented.help)")")
        dot.contentTintColor = Self.color(presented.tone)
        action = presented.action
        actionButton.isHidden = presented.action == nil
        needsLayout = true
    }

    func holdEckoSwitch() {
        eckoSwitch.isEnabled = false
    }

    private static func color(_ tone: MenuPresentation.Tone) -> NSColor {
        switch tone {
        case .on: return .systemGreen
        case .paused: return .systemOrange
        case .off: return .tertiaryLabelColor
        case .problem: return .systemRed
        }
    }

    @objc private func eckoSwitched() {
        onEcko?(eckoSwitch.state == .on)
    }

    override func draw(_ dirtyRect: NSRect) {
        guard enclosingMenuItem?.isHighlighted == true, !actionButton.isHidden else { return }
        NSColor.quaternaryLabelColor.setFill()
        NSBezierPath(roundedRect: bounds.insetBy(dx: 5, dy: 0), xRadius: 5, yRadius: 5).fill()
    }

    override var acceptsFirstResponder: Bool { true }

    override func keyDown(with event: NSEvent) {
        guard enclosingMenuItem?.isHighlighted == true, MenuKeys.activates(event), !actionButton.isHidden else { return super.keyDown(with: event) }
        actionPressed()
    }

    @objc private func actionPressed() {
        if let action { onAction?(action) }
    }

    override func layout() {
        super.layout()
        let right = bounds.width - MenuMetrics.trailing
        let top = bounds.height - 6
        let switchSize = eckoSwitch.fittingSize
        let titleHeight = title.fittingSize.height
        let firstLine = top - max(titleHeight, switchSize.height)
        eckoSwitch.frame = NSRect(x: right - switchSize.width, y: firstLine + (max(titleHeight, switchSize.height) - switchSize.height) / 2, width: switchSize.width, height: switchSize.height)
        title.frame = NSRect(x: MenuMetrics.leading, y: firstLine + (max(titleHeight, switchSize.height) - titleHeight) / 2, width: eckoSwitch.frame.minX - 8 - MenuMetrics.leading, height: titleHeight)
        let statusHeight = status.fittingSize.height
        let secondLine: CGFloat = 5
        let buttonSize = actionButton.fittingSize
        let lineHeight = max(statusHeight, buttonSize.height)
        actionButton.frame = NSRect(x: right - buttonSize.width, y: secondLine + (lineHeight - buttonSize.height) / 2, width: buttonSize.width, height: buttonSize.height)
        let textRight = actionButton.isHidden ? right : actionButton.frame.minX - 6
        dot.frame = NSRect(x: MenuMetrics.leading, y: secondLine + (lineHeight - 8) / 2, width: 8, height: 8)
        status.frame = NSRect(x: dot.frame.maxX + 5, y: secondLine + (lineHeight - statusHeight) / 2, width: max(0, textRight - dot.frame.maxX - 5), height: statusHeight)
    }
}
