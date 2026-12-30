const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('@expo/config-plugins');

/**
 * Keep the share extension compiling with ExpoAlarmKit around.
 *
 * The extension's generated ExpoModulesProvider.swift references
 * `AlarmKitModule.self` (and `import ExpoAlarmKit`), but the
 * extension target must not depend on the ExpoAlarmKit pod - the
 * class is not visible there, so the archive dies with
 * "cannot find 'AlarmKitModule' in scope".
 *
 * Why the obvious fixes don't work (all tried, all failed):
 *   1. Podfile `exclude: ['expo-alarm-kit']` for the extension -
 *      autolinking resolution is shared across targets, so this
 *      poisoned the resolved package list and broke the APP
 *      provider instead.
 *   2. Explicit `pod 'ExpoAlarmKit'` in the extension target -
 *      the extension provider still failed to compile.
 *   3. Stripping the line in Podfile `post_install` (and even a
 *      Codemagic `sed` after `pod install`) - Expo REGENERATES
 *      the provider at build time: the project integrator adds
 *      an "[Expo] Configure project" script phase (forced
 *      always-out-of-date, placed before Compile Sources) that
 *      runs each target's `expo-configure-project.sh`, which
 *      re-runs the autolinking CLI and rewrites the provider on
 *      every build, overwriting any post_install edit.
 *
 * What deterministically works: that same support script. The
 * integrator writes it during `pod install` integration, and
 * the Podfile `post_install` hook runs after integration, so
 * this plugin appends the strip to the EXTENSION's support
 * script. At build time the strip therefore runs inside Expo's
 * own phase, immediately after the regeneration command and
 * before Compile Sources - every build, regardless of caching.
 * The strip removes both the `import ExpoAlarmKit` line and the
 * `AlarmKitModule.self,` entry, so it holds whether or not the
 * pod ends up linked into the extension. The app target's
 * provider and support script are never touched.
 *
 * Belt and braces, kept from the earlier attempt: the explicit
 * pod declaration in the extension target, and a post_install
 * strip of the pod-install-time copy of the provider file.
 * Codemagic additionally asserts after `pod install` that the
 * extension support script carries the strip and the app
 * provider still references AlarmKitModule (see codemagic.yaml).
 * The extension doesn't use alarms at runtime; nothing about
 * the app target changes.
 *
 * `ios/` is generated on every Codemagic prebuild, so this runs
 * as a dangerous mod on every prebuild (same pattern as
 * withIosDeploymentTarget). Idempotent: re-running never
 * duplicates the pod line, the post_install snippet, or the
 * appended strip.
 */
const EXT_PROVIDER_REL =
  'Target Support Files/Pods-ScheduleShareExtension/ExpoModulesProvider.swift';
const EXT_SUPPORT_REL =
  'Target Support Files/Pods-ScheduleShareExtension/expo-configure-project.sh';

const POST_INSTALL_SNIPPET = `  # Strip ExpoAlarmKit from the share extension's generated modules
  # provider (withAlarmKitExtensionPod plugin): the extension
  # target doesn't link that pod, so the reference breaks its
  # compile ('cannot find AlarmKitModule in scope'). Providers
  # are regenerated at build time by the [Expo] Configure project
  # script phase (expo-configure-project.sh in Target Support
  # Files), which runs before Compile Sources - so strip the
  # pod-install-time copy here AND append the same strip to the
  # extension's support script, where it executes right after
  # Expo's regeneration on every build.
  ext_provider_path = File.join(installer.sandbox.root.to_s, '${EXT_PROVIDER_REL}')
  if File.exist?(ext_provider_path)
    File.write(ext_provider_path, File.read(ext_provider_path).gsub(/^[ \\t]*AlarmKitModule\\.self,\\n/, ''))
  end
  ext_support_script = File.join(installer.sandbox.root.to_s, '${EXT_SUPPORT_REL}')
  if File.exist?(ext_support_script)
    ext_support_content = File.read(ext_support_script)
    unless ext_support_content.include?('withAlarmKitExtensionPod')
      ext_support_content << "\\n# withAlarmKitExtensionPod: the share extension must not reference\\n# ExpoAlarmKit (iOS 17 floor) - strip right after Expo regenerates\\n# this provider at build time (see plugins/withAlarmKitExtensionPod.js).\\n"
      ext_support_content << "sed -i '' -e '/import ExpoAlarmKit/d' -e '/AlarmKitModule\\\\.self,/d' \\"$SRCROOT/Pods/${EXT_PROVIDER_REL}\\" || true\\n"
      File.write(ext_support_script, ext_support_content)
    end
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
      // provider (post_install copy + build-time support script).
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
