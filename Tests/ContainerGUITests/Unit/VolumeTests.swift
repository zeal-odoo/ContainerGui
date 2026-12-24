import Foundation
import XCTest

@testable import ContainerGUI

final class VolumeTests: XCTestCase {
    private func superblock(journal: Bool) -> [UInt8] {
        var data = [UInt8](repeating: 0, count: 1024)
        data[0x38] = 0x53
        data[0x39] = 0xef
        data[4] = 8
        data[12] = 2
        data[0x3a] = 1
        data[0x5c] = journal ? 4 : 0
        return data
    }

    func testRejectsBadOrOverflowingCountersAndHandles64BitCounts() throws {
        var bytes = superblock(journal: true)
        XCTAssertNil(Ext4Snapshot(superblock: [], imageSize: 8192))
        XCTAssertNil(Ext4Snapshot(superblock: bytes, imageSize: 4096))
        bytes[12] = 9
        XCTAssertNil(Ext4Snapshot(superblock: bytes, imageSize: 8192))
        bytes[12] = 2
        bytes[0x60] = 0x84
        bytes[0x150] = 1
        bytes[0x158] = 1
        bytes[0x3a] = 2
        let reading = try XCTUnwrap(Ext4Snapshot(superblock: bytes, imageSize: .max))
        XCTAssertEqual(reading.totalBytes - reading.freeBytes, 6144)
        XCTAssertTrue(reading.hasErrors)
        XCTAssertTrue(reading.needsRecovery)
        bytes[0x153] = 0xff
        XCTAssertNil(Ext4Snapshot(superblock: bytes, imageSize: .max))
        bytes[0x18] = 255
        XCTAssertNil(Ext4Snapshot(superblock: bytes, imageSize: .max))
    }

    func testLabelsMountsJournalAndHostPathIsolation() throws {
        let root = URL(fileURLWithPath: "/private/tmp", isDirectory: true).appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let containers = try CLIOutputParser.parseContainerList(data: Data(#"""
        [{"id":"db","configuration":{"labels":{"project":"blue","token":"hidden","service.access.token":"private"},"mounts":[
          {"type":{"volume":{"name":"data"}},"destination":"/db","options":["ro"]},
          {"type":{"bind":{}},"destination":"/other","source":"host-private"}
        ]},"status":{"state":"running"}}]
        """#.utf8))
        let summary = try XCTUnwrap(containers.items.first)
        XCTAssertEqual(summary.labels?["project"], "blue")
        XCTAssertEqual(summary.labels?["token"], "[REDACTED]")
        XCTAssertEqual(summary.labels?["service.access.token"], "[REDACTED]")
        XCTAssertEqual(summary.volumeMounts?.count, 1)
        for name in ["data", "old", "link", "bad"] {
            let folder = root.appendingPathComponent(name)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let file = folder.appendingPathComponent("volume.img")
            if name == "link" {
                try FileManager.default.createSymbolicLink(at: file, withDestinationURL: root.appendingPathComponent("data/volume.img"))
            } else {
                var image = Data(count: 8192)
                if name != "bad" { image.replaceSubrange(1024..<2048, with: superblock(journal: name == "data")) }
                try image.write(to: file)
            }
        }
        let entries = ["data", "old", "link", "bad", "missing", "../data"].map { name in
            ["configuration": ["name": name, "source": root.path + "/" + name + "/volume.img",
                               "format": "ext4", "sizeInBytes": 8192, "options": ["journal": "ordered"]] as [String: Any]]
        }
        let result = try VolumeList(data: JSONSerialization.data(withJSONObject: entries), containers: containers.items, root: root)
        let first = result.items[0]
        XCTAssertEqual(first.attachments.first?.containerId, "db")
        XCTAssertEqual(first.attachments.first?.readOnly, true)
        XCTAssertNotNil(first.allocatedBytes)
        XCTAssertEqual(first.filesystem?.freeBytes, 2048)
        XCTAssertEqual(first.filesystem?.hasJournal, true)
        XCTAssertEqual(first.journalMode, "ordered")
        XCTAssertEqual(result.items[1].filesystem?.hasJournal, false)
        for item in result.items.dropFirst(2) {
            XCTAssertNil(item.filesystem)
            XCTAssertNil(item.journalMode)
        }
        let encoded = String(decoding: try JSONEncoder.containerGUI.encode(result), as: UTF8.self)
        XCTAssertFalse(encoded.contains(root.path))
        XCTAssertFalse(encoded.contains("volume.img"))
        XCTAssertThrowsError(try VolumeList(data: Data("{}".utf8), containers: []))
        XCTAssertThrowsError(try VolumeList(data: JSONSerialization.data(withJSONObject: entries + entries), containers: []))
    }
}
