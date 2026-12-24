import AppKit

enum FullscreenSpace {
    private typealias ConnectionFn = @convention(c) () -> Int32
    private typealias CurrentSpaceFn = @convention(c) (Int32, CFString) -> UInt64
    private typealias SpaceTypeFn = @convention(c) (Int32, UInt64) -> Int32

    private static let fullscreenType: Int32 = 4

    private static let functions: (connection: ConnectionFn, currentSpace: CurrentSpaceFn, spaceType: SpaceTypeFn)? = {
        guard let sky = dlopen("/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight", RTLD_LAZY),
              let connection = dlsym(sky, "SLSMainConnectionID"),
              let currentSpace = dlsym(sky, "SLSManagedDisplayGetCurrentSpace"),
              let spaceType = dlsym(sky, "SLSSpaceGetType") else {
            return nil
        }
        return (
            unsafeBitCast(connection, to: ConnectionFn.self),
            unsafeBitCast(currentSpace, to: CurrentSpaceFn.self),
            unsafeBitCast(spaceType, to: SpaceTypeFn.self)
        )
    }()

    static func isShowing(on displayID: CGDirectDisplayID) -> Bool {
        guard let functions, let identifier = managedDisplayIdentifier(for: displayID) else { return false }
        let connection = functions.connection()
        let space = functions.currentSpace(connection, identifier)
        return functions.spaceType(connection, space) == fullscreenType
    }

    private static func managedDisplayIdentifier(for displayID: CGDirectDisplayID) -> CFString? {
        guard NSScreen.screensHaveSeparateSpaces else { return "Main" as CFString }
        guard let uuid = CGDisplayCreateUUIDFromDisplayID(displayID)?.takeRetainedValue() else { return nil }
        return CFUUIDCreateString(nil, uuid)
    }
}
