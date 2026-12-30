import AlarmKit
import ExpoModulesCore
import Foundation
import SwiftUI

/// Empty AlarmKit metadata — the system alert only needs the
/// presentation built in `scheduleAlarm`.
@available(iOS 26.0, *)
struct AlarmKitEmptyMetadata: AlarmMetadata {}

@available(iOS 26.0, *)
private func alarmKitWeekday(_ value: Int) -> Locale.Weekday? {
  switch value {
  case 1:
    return .sunday
  case 2:
    return .monday
  case 3:
    return .tuesday
  case 4:
    return .wednesday
  case 5:
    return .thursday
  case 6:
    return .friday
  case 7:
    return .saturday
  default:
    return nil
  }
}

public final class AlarmKitModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ExpoAlarmKit")

    Function("isAvailable") { () -> Bool in
      if #available(iOS 26.0, *) {
        return true
      }
      return false
    }

    AsyncFunction("requestAuthorization") { () async throws -> String in
      guard #available(iOS 26.0, *) else {
        throw NSError(
          domain: "ExpoAlarmKit",
          code: 1,
          userInfo: [NSLocalizedDescriptionKey: "AlarmKit requires iOS 26 or newer"]
        )
      }
      let state = try await AlarmManager.shared.requestAuthorization()
      if state == .authorized {
        return "authorized"
      }
      if state == .denied {
        return "denied"
      }
      return "notDetermined"
    }

    // Options: { id, hour (0-23), minute, weekdays ([1=Sunday..7=Saturday],
    // empty = one-time next occurrence), title, fixedTimestampMs (optional;
    // when > 0 the alarm is one-shot at that instant instead) }.
    // Resolves to the alarm UUID string.
    AsyncFunction("scheduleAlarm") { (options: [String: Any]) async throws -> String in
      guard #available(iOS 26.0, *) else {
        throw NSError(
          domain: "ExpoAlarmKit",
          code: 1,
          userInfo: [NSLocalizedDescriptionKey: "AlarmKit requires iOS 26 or newer"]
        )
      }
      let idString = options["id"] as? String ?? UUID().uuidString
      guard let uuid = UUID(uuidString: idString) else {
        throw NSError(
          domain: "ExpoAlarmKit",
          code: 2,
          userInfo: [NSLocalizedDescriptionKey: "Invalid alarm id"]
        )
      }

      func intNumber(_ key: String) -> Int {
        if let number = options[key] as? NSNumber {
          return number.intValue
        }
        if let int = options[key] as? Int {
          return int
        }
        if let double = options[key] as? Double {
          return Int(double)
        }
        return 0
      }

      let hour = intNumber("hour")
      let minute = intNumber("minute")
      let title = (options["title"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "Alarm"

      let schedule: Alarm.Schedule
      if let fixedMs = options["fixedTimestampMs"] as? NSNumber, fixedMs.doubleValue > 0 {
        schedule = .fixed(Date(timeIntervalSince1970: fixedMs.doubleValue / 1000.0))
      } else {
        var weekdays = Set<Locale.Weekday>()
        if let rawWeekdays = options["weekdays"] as? [NSNumber] {
          for raw in rawWeekdays {
            if let day = alarmKitWeekday(raw.intValue) {
              weekdays.insert(day)
            }
          }
        } else if let rawWeekdays = options["weekdays"] as? [Int] {
          for raw in rawWeekdays {
            if let day = alarmKitWeekday(raw) {
              weekdays.insert(day)
            }
          }
        }
        let time = Alarm.Schedule.Relative.Time(hour: hour, minute: minute)
        schedule = .relative(.init(
          time: time,
          repeats: weekdays.isEmpty ? .never : .weekly(Array(weekdays))
        ))
      }

      let alertContent = AlarmPresentation.Alert(
        title: LocalizedStringResource(stringLiteral: title),
        stopButton: AlarmButton(
          text: "Stop",
          textColor: .white,
          systemImageName: "stop.circle"
        ),
        secondaryButton: nil,
        secondaryButtonBehavior: nil
      )
      let attributes = AlarmAttributes(
        presentation: AlarmPresentation(alert: alertContent),
        metadata: AlarmKitEmptyMetadata(),
        tintColor: Color.blue
      )
      // `sound` defaults to the system alarm sound; no countdown /
      // secondary button in v1 (system Stop only), so no Live
      // Activity widget extension is required.
      let configuration: AlarmManager.AlarmConfiguration<AlarmKitEmptyMetadata> = .alarm(
        schedule: schedule,
        attributes: attributes
      )
      _ = try await AlarmManager.shared.schedule(id: uuid, configuration: configuration)
      return uuid.uuidString
    }

    AsyncFunction("cancelAlarm") { (id: String) in
      guard #available(iOS 26.0, *) else { return }
      guard let uuid = UUID(uuidString: id) else { return }
      try? AlarmManager.shared.cancel(id: uuid)
    }
  }
}
