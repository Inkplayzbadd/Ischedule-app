const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('@expo/config-plugins');

/**
 * Keep the share extension compiling with ExpoAlarmKit around.
 *
 * The extension's generated ExpoModulesProvider.swift references
 * `AlarmKitModule.self`, but the extension target must not depend
 * on the ExpoAlarmKit pod - without a link the archive dies with
 * "cannot find 'AlarmKitModule' in scope" (Pods-ScheduleShare
 * Extension/ExpoModulesProvider.swift). Two mechanisms were tried
 * and both flipped the failure between targets, because Expo
 * autolinking resolution is shared across targets:
 *   1. Podfile `exclude: ['expo-alarm-kit']` for the extension -
 *      fixed the extension, broke the APP provider instead.
 *   2. Explicit `pod 'ExpoAlarmKit'` in the extension target -
 *      app fine again, extension still failed (the generated
 *      provider compile doesn't pick the class up from there).
 *
 * What deterministically works: providers are generated during
 * `pod install`'s user-project integration step, and the Podfile
 * `post_install` hook runs AFTER that. So this plugin
 *   a) declares the pod in the extension target (harmless, and
 *      covers the class if a provider ever keeps the reference),
 *      placed before `use_expo_modules!` so autolinking skips its
 *      own duplicate add, and
 *   b) injects a post_install snippet that deletes the
 *      `AlarmKitModule.self,` line from the EXTENSION's generated
 *      provider file only. The app's provider file is a different
 *      file and is never touched.
 * Codemagic additionally asserts both files' contents after
 * `pod install` (see codemagic.yaml), so a regression fails loudly
 * there instead of mid-archive. The extension doesn't use alarms
 * at runtime; nothing about the app target changes.
 *
 * `ios/` is generated on every Codemagic prebuild, so this runs as
 * a dangerous mod on every prebuild (same pattern as
 * withIosDeploymentTarget). Idempotent: re-running never duplicates
 * the pod line or the post_install snippet.
 */
const EXT_PROVIDER_REL =
  'Target Support Files/Pods-ScheduleShareExtension/ExpoModulesProvider.swift';

const POST_INSTALL_SNIPPET = `
  # Strip ExpoAlarmKit from the share extension's generated modules
  # provider (withAlarmKitExtensionPod plugin): the extension
  # target doesn't link that pod, so the reference breaks its
  # compile ('cannot find AlarmKitModule in scope'). Post_install
  # runs after providers are generated, so this rewrite is final.
  ext_provider_path = File.join(installer.sandbox.root.to_s, '${EXT_PROVIDER_REL}')
  if File.exist?(ext_provider_path)
    File.write(ext_provider_path, File.read(ext_provider_path).gsub(/^[ \\t]*AlarmKitModule\\.self,\\n/, ''))
  end
`;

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
      let podfile = fs.readFileSync(podfilePath, 'utf8');

      // (a) Link the pod into the extension target, before its
      // use_expo_modules! call (autolinking then skips its own add).
      if (!podfile.includes("pod 'ExpoAlarmKit'")) {
        podfile = podfile.replace(
          /(target 'ScheduleShareExtension' do[^\n]*\n)/,
          (match, blockStart) =>
            `${blockStart}  pod 'ExpoAlarmKit', :path => '../modules/expo-alarm-kit'\n`,
        );
      }

      // (b) Strip the reference from the extension's generated
      // provider in post_install (runs after provider generation).
      if (!podfile.includes(EXT_PROVIDER_REL)) {
        podfile = podfile.replace(
          /(post_install do \|installer\|\n)/,
          `$1${POST_INSTALL_SNIPPET}`,
        );
      }

      fs.writeFileSync(podfilePath, podfile);
      return config;
    },
  ]);
}

module.exports = withAlarmKitExtensionPod;
