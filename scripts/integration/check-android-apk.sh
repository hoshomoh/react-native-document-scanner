#!/usr/bin/env bash
# Static checks on the example app's release APK (built by run-android.sh or
# `./gradlew assembleRelease`):
#
#   1. The library's own manifest declares no permissions.
#   2. The example's release APK has no network permission. ML Kit's logging
#      transport declares INTERNET; the example removes it (src/release manifest),
#      and the integration suite runs on this APK — so this proves the library
#      works with no network access at all.
#   3. Every native library has 16 KB-aligned LOAD segments, and the APK is
#      zip-aligned for 16 KB pages (Google Play requirement for new apps/updates).
#
#   scripts/integration/check-android-apk.sh [path/to/app-release.apk]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
APK="${1:-$ROOT/example/android/app/build/outputs/apk/release/app-release.apk}"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
BUILD_TOOLS="$(ls -d "$SDK"/build-tools/* | sort -V | tail -1)"
READELF="$(ls -d "$SDK"/ndk/*/toolchains/llvm/prebuilt/*/bin/llvm-readelf 2>/dev/null | sort -V | tail -1)"
status=0

echo "▸ APK: $APK"

echo "▸ Library manifest"
LIB_MANIFEST="$(find "$ROOT/android/build/intermediates" -path '*merged_manifest*' -name AndroidManifest.xml 2>/dev/null | head -1)"
if [ -z "$LIB_MANIFEST" ]; then
  echo "✖ Library merged manifest not found (build the example first)"
  status=1
elif grep -q "uses-permission" "$LIB_MANIFEST"; then
  grep "uses-permission" "$LIB_MANIFEST" | sed 's/^/    /'
  echo "✖ The library declares permissions"
  status=1
else
  echo "✔ The library declares no permissions"
fi

echo "▸ APK permissions"
permissions="$("$BUILD_TOOLS/aapt2" dump permissions "$APK")"
echo "$permissions" | sed 's/^/    /'
if echo "$permissions" | grep -q -E "android.permission.(INTERNET|ACCESS_NETWORK_STATE)"; then
  echo "✖ Network permission in the release APK"
  status=1
else
  echo "✔ No network permissions — the suite ran with no way to reach the network"
fi

echo "▸ 16 KB page alignment"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
unzip -q -o "$APK" 'lib/*' -d "$work" 2>/dev/null || true
if [ -z "$(find "$work" -name '*.so' 2>/dev/null)" ]; then
  echo "✖ No native libraries found in the APK"
  status=1
elif [ -z "$READELF" ]; then
  echo "✖ llvm-readelf not found (install the Android NDK)"
  status=1
else
  misaligned=0
  while IFS= read -r so; do
    # LOAD segment alignment is the last column of `readelf -lW` (e.g. 0x4000 = 16 KB).
    for align in $("$READELF" -lW "$so" | awk '/LOAD/ {print $NF}' | sort -u); do
      if [ $((align)) -lt 16384 ]; then
        echo "✖ ${so#"$work"/}: LOAD alignment $align (< 16 KB)"
        misaligned=1
        status=1
      fi
    done
  done < <(find "$work" -name '*.so')
  [ $misaligned -eq 0 ] && echo "✔ All $(find "$work" -name '*.so' | wc -l | tr -d ' ') native libraries are 16 KB aligned"
fi

if "$BUILD_TOOLS/zipalign" -c -P 16 4 "$APK"; then
  echo "✔ zipalign -P 16 verification passed"
else
  echo "✖ APK is not zip-aligned for 16 KB pages"
  status=1
fi

exit $status
