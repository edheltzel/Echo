import Carbon
import EckoMenuCore

@MainActor
final class HotKey {
    static let shared = HotKey()

    var action: (() -> Void)?
    private var ref: EventHotKeyRef?
    private var handler: EventHandlerRef?

    func register(_ shortcut: Shortcut?) {
        unregister()
        guard let shortcut else { return }
        installHandler()
        let id = EventHotKeyID(signature: OSType(0x45434B4F), id: 1)
        RegisterEventHotKey(shortcut.keyCode, shortcut.carbonModifiers, id, GetApplicationEventTarget(), 0, &ref)
    }

    func unregister() {
        if let ref { UnregisterEventHotKey(ref) }
        ref = nil
    }

    private func installHandler() {
        guard handler == nil else { return }
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in
            DispatchQueue.main.async {
                MainActor.assumeIsolated { HotKey.shared.action?() }
            }
            return noErr
        }, 1, &spec, nil, &handler)
    }
}
