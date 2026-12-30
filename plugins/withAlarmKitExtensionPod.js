const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('@expo/config-plugins');

/**
 * Link ExpoAlarmKit into the ScheduleShareExtension target.
 *
 * The extension's generated ExpoModulesProvider.swift references
 * `AlarmKitModule.self`, but the extension target doesn't link the
 * ExpoAlarmKit pod, so the archive dies with
 * "cannot find 'AlarmKitModule' in scope" in
 * Pods-ScheduleShareExtension/ExpoModulesProvider.swift.
 *
 * The obvious fix - adding "expo-alarm-kit" to the extension's
 * Podfile `exclude` list - flipped the failure to the APP target's
 * provider instead (autolinking resolution is shared across
 * targets: a manager's resolve result feeds the other target's
 * generated provider/pod set), so we don't touch `exclude` at all.
 * Instead we declare the pod explicitly in the extension target,
 * before its `use_expo_modules!(exclude: exclude)` call: if
 * autolinking's own manager later tries to add the same pod it
 * sees the existing dependency and skips it, and the generated
 * provider's `AlarmKitModule.self` resolves against the linked
 * pod. The extension doesn't use AlarmKit at runtime - linking is
 * purely so the generated provider compiles. The app target is
 * untouched.
 *
 * `ios/` is generated on every Codemagic prebuild, so this runs as
 * a dangerous mod on every prebuild (same pattern as
 * withIosDeploymentTarget). Idempotent: re-running never duplicates
 * the pod line.
 */
function withAlarmKitExtensionPod(config) {
  return withDangerousMod(config, [
    'ios',
    async (config) => {
      const podfilePath = path.join(
        config.modRequest.platformProjectRoot,
        'Podfile',
      );
      if (!fs.existsSync(podfilePath)) {
        return config;
      }
      const podfile = fs.readFileSync(podfilePath, 'utf8');
      const updated = podfile.replace(
        /(target 'ScheduleShareExtension' do[^\n]*\n)/,
        (match, blockStart) => {
          if (podfile.includes("pod 'ExpoAlarmKit'")) {
            return match;
          }
          return `${blockStart}  pod 'ExpoAlarmKit', :path => '../modules/expo-alarm-kit'\n`;
        },
      );
      if (updated !== podfile) {
        fs.writeFileSync(podfilePath, updated);
      }
      return config;
    },
  ]);
}

module.exports = withAlarmKitExtensionPod;
