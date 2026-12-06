import EckoMenuCore
import Foundation

enum Fixtures {
    static func data(_ name: String) throws -> Data {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .appendingPathComponent("Fixtures")
            .appendingPathComponent("\(name).json")
        return try Data(contentsOf: url)
    }

    static func health(_ name: String) throws -> Health {
        try Health.decode(data(name))
    }
}
