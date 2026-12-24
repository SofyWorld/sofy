import Foundation
import os
import SofyWire
import SofyCore
import SofyLog

private let toolsLog = Logger.sofy("device-tools")

/// 后端交给这台手机执行的工具。手机在 hello 里报上自己会哪些，
/// 后端发 device_call，这里执行完把真实结果交回去：写成了才算成，没权限就说没权限，Sofy 照实跟他说。
@MainActor
enum DeviceTools {
    nonisolated static let addEvent = DeviceCall.addEventTool
    nonisolated static let removeEvent = "calendar.remove_event"
    /// 他大概在哪：模糊定位，只到城市。权限页里没给过的，第一次调用时弹定位授权（兜底）。
    nonisolated static let locate = "location.here"

    /// 这台设备会执行的工具。
    nonisolated static let supported = [addEvent, removeEvent, locate]

    static func run(_ call: DeviceCall) async -> DeviceOutcome {
        switch call.tool {
        case addEvent:
            guard let event = call.event else { return .failed("bad_input") }
            switch await PhoneCalendar.add(event, alarm: call.alarm) {
            case .added(let identifier): return DeviceOutcome(ok: true, error: nil, detail: identifier)
            case .denied: return .failed("permission_denied")
            case .failed: return .failed("failed")
            }
        case removeEvent:
            guard let identifier = call.eventId else { return .failed("bad_input") }
            switch await PhoneCalendar.remove(identifier: identifier) {
            case .removed, .missing: return .done
            case .denied: return .failed("permission_denied")
            case .failed: return .failed("failed")
            }
        case locate:
            switch await PhoneLocation.shared.here() {
            case .place(let place):
                let detail = toolsLog.attempt("encode place") { try JSONEncoder().encode(place) }.flatMap { String(data: $0, encoding: .utf8) }
                return DeviceOutcome(ok: true, error: nil, detail: detail)
            case .denied: return .failed("permission_denied")
            case .failed: return .failed("failed")
            }
        default:
            return .failed("unsupported")
        }
    }
}
