import Foundation

public enum LiveLink: Equatable, Sendable {
    case connecting
    case live
    case reconnecting
    case offline

    public enum Event: Sendable {
        case opened
        case closed
        case answered
        case unanswered
    }

    public func after(_ event: Event) -> LiveLink {
        switch event {
        case .opened: .live
        case .closed: self == .offline ? .offline : .reconnecting
        case .unanswered: .offline
        case .answered: self == .offline ? .reconnecting : self
        }
    }

    public var text: String {
        switch self {
        case .connecting: "Connecting…"
        case .live: "Live"
        case .reconnecting: "Reconnecting…"
        case .offline: "Offline"
        }
    }

    public var tone: MenuPresentation.Tone {
        switch self {
        case .live: .on
        case .connecting, .reconnecting: .paused
        case .offline: .problem
        }
    }
}
