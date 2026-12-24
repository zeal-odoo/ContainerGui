import Foundation
import XCTest

@testable import ContainerGUI

final class ReadOnlyCLISmokeTests: XCTestCase {
    func testLiveVersionStatusContainerAndImageReads() async throws {
        try XCTSkipUnless(
            ProcessInfo.processInfo.environment["CONTAINER_GUI_LIVE_READONLY"] == "1",
            "Set CONTAINER_GUI_LIVE_READONLY=1 to run non-mutating compatibility checks"
        )

        let configuration = try AppConfiguration()
        let executableURL = try CLIVersionResolver().resolve(explicitPath: configuration.explicitCLIPath)
        let client = ContainerCLIClient(
            executor: FoundationProcessExecutor(),
            executableURL: executableURL,
            queryTimeout: configuration.queryTimeout,
            maximumOutputBytes: configuration.maximumCommandOutputBytes
        )

        let installation = try await client.installation()
        XCTAssertEqual(installation.compatibility, .supported)
        XCTAssertTrue(["1.3.1", "1.4.1", "1.5.0", "1.6.1", "1.7.1", "1.8.0"].contains(installation.semanticVersion ?? ""))

        let health = try await client.systemHealth()
        XCTAssertNotEqual(health.serviceState, .unknown)
        if health.serviceState == .healthy {
            XCTAssertFalse(health.apiServerVersion?.isEmpty ?? true)
            XCTAssertNotNil(health.apiServerBuild)
            XCTAssertNotNil(health.apiServerCommit)
        }

        let list = try await client.listContainers()
        XCTAssertLessThanOrEqual(list.items.count, 1_000)
        if installation.semanticVersion == "1.8.0" {
            let volumes = try await client.listVolumes()
            XCTAssertEqual(Set(volumes.items.map(\.name)).count, volumes.items.count)
        }
        let images = try await client.listImages()
        XCTAssertLessThanOrEqual(images.items.count, 1_000)
        if let firstImage = images.items.first {
            let inspected = try await client.inspectImage(reference: firstImage.name)
            XCTAssertEqual(inspected.name, firstImage.name)
            XCTAssertEqual(inspected.digest, firstImage.digest)
        }
        for _ in 0..<4 {
            let cancelledWaiter = Task { try await client.containerMetrics() }
            try await Task.sleep(for: .milliseconds(50))
            cancelledWaiter.cancel()
            let metrics = try await client.containerMetrics()
            _ = try? await cancelledWaiter.value
            XCTAssertLessThanOrEqual(metrics.items.count, 1_000)
            XCTAssertEqual(Set(metrics.items.map(\.containerID)).count, metrics.items.count)
            for metric in metrics.items {
                if let cpuPercent = metric.cpuPercent {
                    XCTAssertTrue(cpuPercent.isFinite)
                    XCTAssertGreaterThanOrEqual(cpuPercent, 0)
                }
                if let memoryPercent = metric.memoryPercent {
                    XCTAssertTrue(memoryPercent.isFinite)
                    XCTAssertGreaterThanOrEqual(memoryPercent, 0)
                }
            }
        }
        if let first = list.items.first {
            let detail = try await client.containerDetail(id: first.id)
            XCTAssertEqual(detail.summary.id, first.id)
            assertSensitiveValuesAreRedacted(detail.raw)
        }
    }

    private func assertSensitiveValuesAreRedacted(_ value: JSONValue) {
        switch value {
        case .object(let object):
            for (key, child) in object {
                let normalized = key.lowercased()
                if ["password", "passwd", "secret", "token", "api_key", "apikey", "authorization", "credential", "private_key"]
                    .contains(where: { normalized == $0 || normalized.hasSuffix("_\($0)") }) {
                    XCTAssertEqual(child, .string("[REDACTED]"))
                } else {
                    assertSensitiveValuesAreRedacted(child)
                }
            }
        case .array(let array):
            array.forEach(assertSensitiveValuesAreRedacted)
        default:
            break
        }
    }
}
