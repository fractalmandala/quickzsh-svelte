import Darwin
import Foundation

final class ControlServer {
    static var socketPath: String {
        "\(NSTemporaryDirectory())quickzsh-svelte-\(getuid()).sock"
    }

    static var lockPath: String {
        "\(NSTemporaryDirectory())quickzsh-svelte-\(getuid()).lock"
    }

    static func acquireInstanceLock() -> Int32? {
        let fd = open(lockPath, O_CREAT | O_RDWR, 0o600)
        guard fd >= 0 else { return nil }
        _ = fcntl(fd, F_SETFD, FD_CLOEXEC)
        if flock(fd, LOCK_EX | LOCK_NB) != 0 {
            close(fd)
            return nil
        }
        return fd
    }

    static func isDaemonRunning() -> Bool {
        let fd = open(lockPath, O_RDONLY)
        guard fd >= 0 else { return false }
        defer { close(fd) }
        if flock(fd, LOCK_EX | LOCK_NB) == 0 {
            _ = flock(fd, LOCK_UN)
            return false
        }
        return errno == EWOULDBLOCK
    }

    private var fd: Int32 = -1
    private var source: DispatchSourceRead?
    private let handler: ([String], @escaping (String) -> Void) -> Void

    init(handler: @escaping ([String], @escaping (String) -> Void) -> Void) {
        self.handler = handler
    }

    deinit {
        stop()
    }

    func start() {
        let path = Self.socketPath
        unlink(path)

        let sock = socket(AF_UNIX, SOCK_STREAM, 0)
        guard sock >= 0 else { return }

        var addr = sockaddr_un()
        addr.sun_family = sa_family_t(AF_UNIX)
        let bytes = Array(path.utf8)
        guard bytes.count < MemoryLayout.size(ofValue: addr.sun_path) else {
            close(sock)
            return
        }
        withUnsafeMutablePointer(to: &addr.sun_path) { ptr in
            ptr.withMemoryRebound(to: UInt8.self, capacity: bytes.count + 1) { dst in
                for i in 0..<bytes.count { dst[i] = bytes[i] }
                dst[bytes.count] = 0
            }
        }

        let bindRes = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                bind(sock, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
            }
        }
        guard bindRes == 0, listen(sock, 16) == 0 else {
            close(sock)
            return
        }
        _ = chmod(path, 0o600)
        _ = fcntl(sock, F_SETFL, O_NONBLOCK)
        self.fd = sock

        let src = DispatchSource.makeReadSource(fileDescriptor: sock, queue: .main)
        src.setEventHandler { [weak self] in
            self?.acceptClient()
        }
        src.resume()
        self.source = src
    }

    func stop() {
        source?.cancel()
        source = nil
        if fd >= 0 {
            close(fd)
            fd = -1
        }
        unlink(Self.socketPath)
    }

    private func acceptClient() {
        guard fd >= 0 else { return }
        let client = accept(fd, nil, nil)
        guard client >= 0 else { return }
        _ = fcntl(client, F_SETFL, 0)
        var tv = timeval(tv_sec: 0, tv_usec: 500_000)
        setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &tv, socklen_t(MemoryLayout<timeval>.size))

        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            var buf = [UInt8](repeating: 0, count: 4096)
            let n = read(client, &buf, buf.count - 1)
            guard n > 0 else {
                close(client)
                return
            }
            let raw = Data(buf[0..<n])
            let parts = Self.decodeArgs(from: raw)
            DispatchQueue.main.async {
                guard let self else {
                    close(client)
                    return
                }
                self.handler(parts) { reply in
                    let out = reply.hasSuffix("\n") ? reply : reply + "\n"
                    _ = out.withCString { cstr in
                        write(client, cstr, strlen(cstr))
                    }
                    close(client)
                }
            }
        }
    }

    private static let jsonDecoder = JSONDecoder()
    private static let jsonEncoder = JSONEncoder()

    private static func decodeArgs(from data: Data) -> [String] {
        guard let text = String(data: data, encoding: .utf8)?
            .trimmingCharacters(in: .whitespacesAndNewlines),
              !text.isEmpty else {
            return []
        }
        if text.hasPrefix("["),
           let jsonData = text.data(using: .utf8),
           let parsed = try? jsonDecoder.decode([String].self, from: jsonData) {
            return parsed
        }
        return text.split(separator: " ").map(String.init)
    }

    static func request(_ args: [String]) -> String? {
        let path = socketPath
        let sock = socket(AF_UNIX, SOCK_STREAM, 0)
        guard sock >= 0 else { return nil }
        defer { close(sock) }

        var addr = sockaddr_un()
        addr.sun_family = sa_family_t(AF_UNIX)
        let bytes = Array(path.utf8)
        guard bytes.count < MemoryLayout.size(ofValue: addr.sun_path) else { return nil }
        withUnsafeMutablePointer(to: &addr.sun_path) { ptr in
            ptr.withMemoryRebound(to: UInt8.self, capacity: bytes.count + 1) { dst in
                for i in 0..<bytes.count { dst[i] = bytes[i] }
                dst[bytes.count] = 0
            }
        }

        let connRes = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                connect(sock, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
            }
        }
        guard connRes == 0 else { return nil }

        let payload: Data
        if var encoded = try? jsonEncoder.encode(args) {
            encoded.append(0x0A)
            payload = encoded
        } else {
            payload = Data((args.joined(separator: " ") + "\n").utf8)
        }
        payload.withUnsafeBytes { raw in
            guard let base = raw.baseAddress else { return }
            _ = write(sock, base, raw.count)
        }

        var response = Data()
        var buf = [UInt8](repeating: 0, count: 4096)
        while true {
            let n = read(sock, &buf, buf.count)
            if n <= 0 { break }
            response.append(buf, count: n)
        }
        return String(data: response, encoding: .utf8) ?? ""
    }

    static func send(_ args: [String]) -> Int32 {
        guard let output = request(args) else {
            fputs("quickzsh-svelte is not running\n", stderr)
            return 1
        }
        if !output.isEmpty {
            print(output, terminator: "")
        }
        return 0
    }
}
