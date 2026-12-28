const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('@expo/config-plugins');

/**
 * Fix the `fmt` Pod compile failure under Xcode 26.6:
 *
 *   CompileC ... ios/Pods/fmt/src/format.cc (in target 'fmt')
 *   error: call to consteval function
 *     'fmt::basic_format_string<...>::basic_format_string<...>'
 *     is not a constant expression   (in fmt/format-inl.h)
 *
 * React Native 0.81 (Expo SDK 54) pins fmt 11.0.2
 * (react-native/third-party-podspecs/fmt.podspec + RCT-Folly), and
 * Xcode 26's Clang enforces consteval call sites strictly when the
 * pod compiles as C++20 (React Native's default). This only bites
 * because we build React Native from source
 * (`ios.buildReactNativeFromSource`, stamped by
 * withIosDeploymentTarget): with prebuilt RN dependencies the fmt
 * pod is never compiled. Upstream fixed this in fmt 12.1.0
 * (fmtlib/fmt#4740); React Native picked it up in 0.83.5 / 0.85+,
 * which we are not on.
 *
 * `ios/` is not committed - `expo prebuild --clean` regenerates the
 * Podfile on every Codemagic build - so this plugin inserts the
 * workaround into the generated Podfile's `post_install` block
 * (after `react_native_post_install`, which is what raises every
 * pod to C++20, so our override wins):
 *   1. Force `FMT_USE_CONSTEVAL 0` in the downloaded fmt/base.h.
 *      A `-DFMT_USE_CONSTEVAL=0` build flag cannot work on 11.0.2
 *      because base.h redefines the macro unconditionally; fmt
 *      then uses its fully functional `constexpr` fallback.
 *      WARNING: the gsub replacement must stay a backslash-free
 *      literal. The first version used a Ruby gsub backreference
 *      ('\g<1>0', Perl syntax Ruby does not interpret for unnamed
 *      groups), so pod install wrote the literal text \g<1>0 into
 *      base.h line 127 and every TU including fmt headers failed
 *      with 'expected unqualified-id'. A replacement containing no
 *      backslashes is inserted verbatim by Ruby - always.
 *   2. Compile only the `fmt` pod target as C++17, where the
 *      consteval format-string code is not compiled at all.
 * Together these cover both fmt's own format.cc and any other
 * C++20 pod that includes fmt headers. Drop this plugin once
 * React Native ships fmt >= 12.1.
 */
const FMT_WORKAROUND_SNIPPET = [
  "    # fmt 11.0.2 + Xcode 26 workaround (fmt_xcode26_workaround):",
  "    # Xcode 26 clang rejects fmt 11.0.2's consteval format-string",
  "    # checks under C++20 ('call to consteval function ... is not a",
  "    # constant expression' in fmt/format-inl.h). See",
  "    # plugins/withFmtXcode26Workaround.js. Drop once RN ships fmt >= 12.1.",
  "    fmt_base_h = File.join(installer.sandbox.root, 'fmt', 'include', 'fmt', 'base.h')",
  '    if File.exist?(fmt_base_h)',
  '      fmt_base_content = File.read(fmt_base_h)',
  "      # NOTE: the replacement string must contain no backslashes -",
  "      # Ruby gsub inserts backslash-free replacements verbatim, while",
  "      # backreference syntax (\\1, \\g<1>) is not portable here and",
  "      # previously corrupted base.h with a literal '\\g<1>0' line.",
  "      fmt_patched_content = fmt_base_content.gsub(/^\\s*#\\s*define\\s+FMT_USE_CONSTEVAL\\s+1\\b/, '#define FMT_USE_CONSTEVAL 0')",
  '      if fmt_patched_content != fmt_base_content',
  '        File.chmod(0644, fmt_base_h)',
  '        File.write(fmt_base_h, fmt_patched_content)',
  "        puts '[fmt_xcode26_workaround] Patched Pods/fmt/include/fmt/base.h: FMT_USE_CONSTEVAL 1 -> 0'",
  '      end',
  '    end',
  '    installer.pods_project.targets.each do |target|',
  "      next unless target.name == 'fmt'",
  '',
  '      target.build_configurations.each do |build_config|',
  "        build_config.build_settings['CLANG_CXX_LANGUAGE_STANDARD'] = 'c++17'",
  '      end',
  '    end',
].join('\n');

function withFmtXcode26Workaround(config) {
  return withDangerousMod(config, [
    'ios',
    async (config) => {
      const projectRoot = config.modRequest.platformProjectRoot;
      const podfilePath = path.join(projectRoot, 'Podfile');
      const podfile = fs.readFileSync(podfilePath, 'utf8');

      if (!podfile.includes('fmt_xcode26_workaround')) {
        // The generated Podfile ends with the post_install block:
        //   post_install do |installer|
        //     react_native_post_install(...)
        //   end
        // end
        // Insert as the block's last statements so everything above
        // (react_native_post_install setting C++20) has already run.
        const postInstallIndex = podfile.indexOf('post_install do |installer|');
        const blockEndIndex =
          postInstallIndex >= 0
            ? podfile.indexOf('\n  end\nend', postInstallIndex)
            : -1;

        if (blockEndIndex >= 0) {
          const updatedPodfile =
            podfile.slice(0, blockEndIndex) +
            '\n' +
            FMT_WORKAROUND_SNIPPET +
            podfile.slice(blockEndIndex);
          fs.writeFileSync(podfilePath, updatedPodfile);
        } else {
          console.warn(
            '[withFmtXcode26Workaround] Could not find the Podfile ' +
              'post_install block; skipping the fmt 11.0.2 / Xcode 26 ' +
              'workaround. The fmt pod may fail to compile - check the ' +
              'generated Podfile template.',
          );
        }
      }

      return config;
    },
  ]);
}

module.exports = withFmtXcode26Workaround;
