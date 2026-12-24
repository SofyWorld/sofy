import Foundation
import os
import Testing
import SofyLog

/// 代替 try? 的几个帮手（SofyLog 包）：失败照样往下走、给 nil，原因只写种类和代码，不带内容。
struct LogTests {
    private let log = Logger.sofy("tests")

    private enum Sample: Error {
        case plain
        case carrying(String)
    }

    @Test func attemptGivesTheValueOrNil() async {
        #expect(log.attempt("sum") { 1 + 1 } == 2)
        #expect(log.attempt("fail") { () throws -> Int in throw Sample.plain } == nil)
        let fetched = await log.attempt("async") { () async throws -> String in "ok" }
        #expect(fetched == "ok")
        let failed = await log.attempt("async fail") { () async throws -> String in throw CancellationError() }
        #expect(failed == nil)
    }

    @Test func reasonsCarryNoContent() throws {
        #expect(Sample.plain.logReason.hasSuffix("Sample.plain"))
        let carrying = Sample.carrying("他说的一句话").logReason
        #expect(carrying.hasSuffix("Sample.carrying"))
        #expect(!carrying.contains("他说的"))
        #expect(URLError(.notConnectedToInternet).logReason == "URLError -1009")
        #expect(CancellationError().logReason == "cancelled")

        struct Shape: Decodable { let name: String }
        do {
            _ = try JSONDecoder().decode(Shape.self, from: Data(#"{"name": 3}"#.utf8))
            Issue.record("应该解不开")
        } catch {
            #expect(error.logReason == "type mismatch at name")
        }
    }

    @Test func missingFilesAreNotErrors() throws {
        let folder = FileManager.default.temporaryDirectory.appending(path: "sofy-log-tests-\(UUID().uuidString)")
        let file = folder.appending(path: "a.txt")
        #expect(Data.readIfPresent(file, log: log) == nil)
        FileManager.default.removeIfPresent(file, log: log)
        #expect(FileManager.default.makeDirectory(folder, log: log))
        try Data("hi".utf8).write(to: file)
        #expect(Data.readIfPresent(file, log: log) == Data("hi".utf8))
        FileManager.default.removeIfPresent(folder, log: log)
        #expect(!FileManager.default.fileExists(atPath: folder.path))
    }
}
