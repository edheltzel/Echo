// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "EckoMenu",
    platforms: [.macOS(.v14)],
    products: [
        .executable(name: "EckoMenu", targets: ["EckoMenu"]),
    ],
    targets: [
        .target(name: "EckoMenuCore"),
        .executableTarget(name: "EckoMenu", dependencies: ["EckoMenuCore"]),
        .testTarget(
            name: "EckoMenuCoreTests",
            dependencies: ["EckoMenuCore"],
            resources: [.copy("Fixtures")]
        ),
    ]
)
