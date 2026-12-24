// swift-tools-version: 5.10
import PackageDescription

let package = Package(
    name: "quickzsh-svelte",
    platforms: [.macOS(.v14)],
    products: [
        .executable(name: "quickzsh-svelte", targets: ["QuickZshSvelte"])
    ],
    targets: [
        .executableTarget(
            name: "QuickZshSvelte",
            path: "Sources/QuickZshSvelte",
            linkerSettings: [
                .linkedFramework("AppKit"),
                .linkedFramework("QuartzCore"),
                .linkedFramework("CoreGraphics"),
                .linkedFramework("CoreText"),
                .linkedFramework("CoreVideo"),
                .linkedFramework("CoreAudio"),
                .linkedFramework("AudioToolbox"),
                .linkedFramework("AVFoundation"),
                .linkedFramework("IOKit"),
                .linkedFramework("Network")
            ]
        )
    ]
)
