import Darwin
import Foundation

struct VolumeMount: Codable, Equatable, Sendable {
    let name: String
    let destination: String
    let readOnly: Bool

    init?(_ raw: JSONValue) {
        guard let mount = raw.objectValue,
              let name = mount["type"]?.objectValue?["volume"]?.objectValue?["name"]?.stringValue,
              !name.isEmpty, let path = mount["destination"]?.stringValue else { return nil }
        self.name = name
        destination = path
        readOnly = mount["options"]?.arrayValue?.contains(.string("ro")) == true
    }
}

struct VolumeList: Encodable, Sendable {
    struct Attachment: Encodable, Sendable {
        let containerId: String
        let state: ContainerState
        let destination: String
        let readOnly: Bool
    }

    struct Item: Encodable, Sendable {
        let name: String
        let format: String
        let capacityBytes: Int64?
        let allocatedBytes: Int64?
        let filesystem: Ext4Snapshot?
        let journalMode: String?
        let attachments: [Attachment]
    }

    private struct RawVolume: Decodable {
        struct Configuration: Decodable {
            let name: String
            let source: String?
            let format: String?
            let sizeInBytes: Int64?
            let options: [String: String]?
        }
        let configuration: Configuration
    }

    let items: [Item]
    let observedAt: Date

    init(data: Data, containers: [ContainerSummary], root: URL = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent("Library/Application Support/com.apple.container/volumes")) throws {
        let volumes = try JSONDecoder.containerGUI.decode([RawVolume].self, from: data)
        guard volumes.count <= 1_000,
              Set(volumes.map(\.configuration.name)).count == volumes.count else { throw ContainerCLIError.invalidOutput }
        var links: [String: [Attachment]] = [:]
        for container in containers {
            for mount in container.volumeMounts ?? [] {
                links[mount.name, default: []].append(Attachment(
                    containerId: container.id, state: container.state,
                    destination: mount.destination, readOnly: mount.readOnly
                ))
            }
        }
        items = try volumes.map { raw in
            let config = raw.configuration
            guard !config.name.isEmpty else { throw ContainerCLIError.invalidOutput }
            let image = Self.readImage(config, root: root)
            let mode = config.options?["journal"]
            return Item(
                name: config.name, format: config.format ?? "—",
                capacityBytes: config.sizeInBytes.flatMap { $0 > 0 ? $0 : nil },
                allocatedBytes: image.allocated, filesystem: image.filesystem,
                journalMode: image.filesystem?.hasJournal == true && ["ordered", "writeback", "journal"].contains(mode)
                    ? mode : nil,
                attachments: links[config.name] ?? []
            )
        }
        observedAt = Date()
    }

    private static func readImage(_ config: RawVolume.Configuration, root: URL) -> (allocated: Int64?, filesystem: Ext4Snapshot?) {
        // Read only the expected regular file for a local named volume, never an arbitrary CLI path.
        let unavailable: (Int64?, Ext4Snapshot?) = (nil, nil)
        guard config.name.range(of: #"\A[A-Za-z0-9][A-Za-z0-9_.-]*\z"#, options: .regularExpression) != nil,
              let source = config.source, source == root.path + "/" + config.name + "/volume.img" else { return unavailable }
        let fd = open(source, O_RDONLY | O_CLOEXEC | O_NOFOLLOW_ANY | O_NONBLOCK)
        guard fd >= 0 else { return unavailable }
        defer { close(fd) }
        var info = stat()
        guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFREG, info.st_nlink == 1 else { return unavailable }
        let allocated = info.st_blocks * 512
        var bytes = [UInt8](repeating: 0, count: 1024)
        guard config.format == "ext4", pread(fd, &bytes, 1024, 1024) == 1024 else { return (allocated, nil) }
        return (allocated, Ext4Snapshot(superblock: bytes, imageSize: info.st_size))
    }
}

// On-disk counters can lag a mounted filesystem. They do not constitute a filesystem check.
struct Ext4Snapshot: Encodable, Sendable {
    let totalBytes: Int64
    let freeBytes: Int64
    let hasJournal: Bool
    let hasErrors: Bool
    let needsRecovery: Bool

    init?(superblock bytes: [UInt8], imageSize: Int64) {
        guard bytes.count == 1024 else { return nil }
        func u16(_ offset: Int) -> Int64 {
            Int64(bytes[offset]) | Int64(bytes[offset + 1]) << 8
        }
        func u32(_ offset: Int) -> Int64 {
            u16(offset) | u16(offset + 2) << 16
        }
        // Linux ext4 superblock, little endian. High block counters require INCOMPAT_64BIT.
        guard u16(0x38) == 0xef53, u32(0x18) <= 6 else { return nil }
        let blockSize: Int64 = 1024 << u32(0x18)
        let incompat = u32(0x60)
        let wide = incompat & 0x80 != 0
        let blocks = u32(0x04) | (wide ? u32(0x150) << 32 : 0)
        let free = u32(0x0c) | (wide ? u32(0x158) << 32 : 0)
        guard blocks > 0, blocks <= imageSize / blockSize, free >= 0, free <= blocks else { return nil }
        totalBytes = blocks * blockSize
        freeBytes = free * blockSize
        hasJournal = u32(0x5c) & 4 != 0
        hasErrors = u16(0x3a) & 2 != 0
        needsRecovery = u16(0x3a) & 1 == 0 || incompat & 4 != 0
    }
}
