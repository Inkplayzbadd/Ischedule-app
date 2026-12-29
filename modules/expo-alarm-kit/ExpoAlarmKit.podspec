require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

Pod::Spec.new do |s|
  s.name = 'ExpoAlarmKit'
  s.version = package['version']
  s.summary = 'AlarmKit-backed system alarms (iOS 26+)'
  s.description = 'Schedules real system alarms via AlarmKit on iOS 26+, complementing the JS local-notification fallback used on older systems.'
  s.author = ''
  s.homepage = 'https://github.com/Inkplayzbadd/Ischedule-app'
  s.platforms = { :ios => '17.0' }
  s.swift_version = '5.9'
  s.source = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = 'ios/**/*.swift'
end
