import Foundation

public struct Shortcut: Codable, Equatable, Sendable {
    public enum Modifier: String, Codable, CaseIterable, Sendable {
        case control
        case option
        case shift
        case command

        var glyph: String {
            switch self {
            case .control: "⌃"
            case .option: "⌥"
            case .shift: "⇧"
            case .command: "⌘"
            }
        }

        var carbon: UInt32 {
            switch self {
            case .command: 0x0100
            case .shift: 0x0200
            case .option: 0x0800
            case .control: 0x1000
            }
        }
    }

    public enum Recording: Equatable, Sendable {
        case set(Shortcut)
        case clear
        case cancel
        case ignore
    }

    public var keyCode: UInt32
    public var key: String
    public var modifiers: Set<Modifier>

    public init?(keyCode: UInt32, key: String, modifiers: Set<Modifier>) {
        guard !modifiers.isDisjoint(with: [.command, .control, .option]) else { return nil }
        let name = Self.names[keyCode] ?? key.uppercased()
        guard !name.isEmpty, !name.unicodeScalars.contains(where: { $0.properties.generalCategory == .privateUse || $0.properties.generalCategory == .control }) else { return nil }
        self.keyCode = keyCode
        self.key = name
        self.modifiers = modifiers
    }

    public static func record(keyCode: UInt32, key: String, modifiers: Set<Modifier>) -> Recording {
        if modifiers.isEmpty, keyCode == 53 { return .cancel }
        if modifiers.isEmpty, keyCode == 51 || keyCode == 117 { return .clear }
        return Shortcut(keyCode: keyCode, key: key, modifiers: modifiers).map(Recording.set) ?? .ignore
    }

    public var display: String {
        Modifier.allCases.filter(modifiers.contains).map(\.glyph).joined() + key
    }

    public var spoken: String {
        (Modifier.allCases.filter(modifiers.contains).map { $0.rawValue.capitalized } + [key]).joined(separator: " ")
    }

    public var carbonModifiers: UInt32 {
        modifiers.reduce(0) { $0 | $1.carbon }
    }

    private static let names: [UInt32: String] = [
        49: "Space", 36: "Return", 48: "Tab", 51: "Delete", 117: "Forward Delete",
        123: "←", 124: "→", 125: "↓", 126: "↑",
        115: "Home", 119: "End", 116: "Page Up", 121: "Page Down",
        122: "F1", 120: "F2", 99: "F3", 118: "F4", 96: "F5", 97: "F6",
        98: "F7", 100: "F8", 101: "F9", 109: "F10", 103: "F11", 111: "F12",
    ]
}
