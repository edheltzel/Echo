import Foundation

public struct ServerEvent: Equatable, Sendable {
    public var name: String
    public var data: String

    public init(name: String, data: String) {
        self.name = name
        self.data = data
    }
}

public struct ServerEventParser: Sendable {
    private var line: [UInt8] = []
    private var name = ""
    private var data: [String] = []
    private var afterReturn = false

    public init() {}

    public mutating func feed(_ byte: UInt8) -> ServerEvent? {
        if byte == UInt8(ascii: "\n"), afterReturn {
            afterReturn = false
            return nil
        }
        afterReturn = byte == UInt8(ascii: "\r")
        guard byte == UInt8(ascii: "\n") || afterReturn else {
            line.append(byte)
            return nil
        }
        let text = String(decoding: line, as: UTF8.self)
        line.removeAll(keepingCapacity: true)
        return take(text)
    }

    public mutating func feed(_ bytes: some Sequence<UInt8>) -> [ServerEvent] {
        bytes.compactMap { feed($0) }
    }

    private mutating func take(_ text: String) -> ServerEvent? {
        if text.isEmpty {
            defer { name = ""; data = [] }
            guard !data.isEmpty else { return nil }
            return ServerEvent(name: name.isEmpty ? "message" : name, data: data.joined(separator: "\n"))
        }
        if text.hasPrefix(":") { return nil }
        let field: Substring
        var value: Substring
        if let colon = text.firstIndex(of: ":") {
            field = text[..<colon]
            value = text[text.index(after: colon)...]
            if value.hasPrefix(" ") { value = value.dropFirst() }
        } else {
            field = Substring(text)
            value = ""
        }
        switch field {
        case "event": name = String(value)
        case "data": data.append(String(value))
        default: break
        }
        return nil
    }
}
