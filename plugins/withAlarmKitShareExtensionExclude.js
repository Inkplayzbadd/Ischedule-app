const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('@expo/config-plugins');

/**
 * Keep ExpoAlarmKit out of the ScheduleShareExtension target.
 *
 * `expo prebuild` generates a Podfile whose share-extension target
 * calls `use_expo_modules!(exclude: exclude)` with
 * `exclude = ["expo-updates"]`. That exclude list filters the
 * generated ExpoModulesProvider.swift for the extension. Without
 * this, the provider references `AlarmKitModule.self`, but the
 * extension doesn't link the ExpoAlarmKit pod — the archive dies
 * with "cannot find 'AlarmKitModule' in scope". Adding the package
 * name to the list drops the module from the extension provider
 * (the extension doesn't need alarms) while the app target keeps
 * using it normally.
 *
 * `ios/` is generated on every Codemagic prebuild, so this runs as
 * a dangerous mod on every prebuild (same pattern as
 * withIosDeploymentTarget). Idempotent: re-running never duplicates
 * the entry.
 */
function withAlarmKitShareExtensionExclude(config) {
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
        /(target 'ScheduleShareExtension' do[\s\S]*?exclude = \[)([^\]]*)\]/,
        (match, prefix, inner) => {
          if (
            inner.includes('"expo-alarm-kit"') ||
            inner.includes("'expo-alarm-kit'")
          ) {
            return match;
          }
          const trimmed = inner.trim();
          const separator = trimmed ? ', ' : '';
          return `${prefix}${trimmed}${separator}"expo-alarm-kit"]`;
        },
      );
      if (updated !== podfile) {
        fs.writeFileSync(podfilePath, updated);
      }
      return config;
    },
  ]);
}

module.exports = withAlarmKitShareExtensionExclude;
