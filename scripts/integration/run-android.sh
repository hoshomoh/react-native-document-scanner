#!/usr/bin/env bash
# Runs the on-device integration suite on a connected Android emulator/device
# against a Release build (bundled JS and assets).
#
#   scripts/integration/run-android.sh
#
# Env: SKIP_BUILD=1 installs an existing APK instead of building.
#      APK=<path> APK to install (default: the example's release output).
#      ABI=<abis> ABIs to build, comma separated (default: the device's ABI).
#      TIMEOUT=<seconds> (default 900). ANDROID_SERIAL selects the device.
# The device log is kept in example/android/app/build/integration-logs/ for CI artifacts.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
# shellcheck source=scripts/integration/common.sh
source "$ROOT/scripts/integration/common.sh"

APK="${APK:-$ROOT/example/android/app/build/outputs/apk/release/app-release.apk}"
LOG_DIR="$ROOT/example/android/app/build/integration-logs"
LOG_FILE="$(make_temp_file dsit-android)"

device_prop() {
  adb shell getprop "$1" 2>/dev/null | tr -d '\r'
}

adb wait-for-device
until [ "$(device_prop sys.boot_completed)" = "1" ]; do sleep 2; done
DEVICE_ABI="$(device_prop ro.product.cpu.abi)"
PAGE_SIZE="$(adb shell getconf PAGE_SIZE 2>/dev/null | tr -d '\r' || echo '?')"
echo "▸ Device: $(device_prop ro.product.model)  API $(device_prop ro.build.version.sdk)  ABI $DEVICE_ABI  page size $PAGE_SIZE"

if [ "${SKIP_BUILD:-0}" != "1" ]; then
  BUILD_ABI="${ABI:-$DEVICE_ABI}"
  echo "▸ Building release APK for $BUILD_ABI"
  # React Native's bundle task does not track asset *content*, so regenerate the
  # bundle and its resources to avoid testing stale fixtures.
  rm -rf "$ROOT/example/android/app/build/generated/res/react" \
         "$ROOT/example/android/app/build/generated/assets/react"
  (cd "$ROOT/example/android" && ./gradlew assembleRelease \
    -PreactNativeArchitectures="$BUILD_ABI" --console=plain -q)
fi

echo "▸ Installing $(basename "$APK")"
adb install -r -d "$APK" >/dev/null

LOG_PID=""
cleanup() {
  if [ -n "$LOG_PID" ]; then kill "$LOG_PID" 2>/dev/null || true; fi
  rm -f "$LOG_FILE"
}
trap cleanup EXIT

adb shell am force-stop "$ANDROID_PACKAGE"
adb logcat -c
adb logcat -v raw ReactNativeJS:I '*:S' >"$LOG_FILE" 2>&1 &
LOG_PID=$!

app_is_running() {
  [ -n "$(adb shell pidof "$ANDROID_PACKAGE" 2>/dev/null | tr -d '\r')" ]
}

echo "▸ Launching docscannerexample://integration"
adb shell am start -W -a android.intent.action.VIEW \
  -d "docscannerexample://integration?simulator=1" "$ANDROID_PACKAGE" >/dev/null
launched_at=$SECONDS

crashed=0
deadline=$((SECONDS + TIMEOUT))
until grep -q "\[DSIT\] DONE" "$LOG_FILE"; do
  if [ $SECONDS -ge $deadline ]; then
    echo "✖ Timed out after ${TIMEOUT}s"
    break
  fi
  if [ $((SECONDS - launched_at)) -gt "$LAUNCH_GRACE_SECONDS" ] && ! app_is_running; then
    echo "✖ The app is no longer running (crashed?)"
    crashed=1
    break
  fi
  sleep 2
done
sleep 1

mkdir -p "$LOG_DIR"
RESULT_LOG="$LOG_DIR/android-api$(device_prop ro.build.version.sdk)-page$PAGE_SIZE.log"
cp "$LOG_FILE" "$RESULT_LOG"

print_suite_lines "$RESULT_LOG"

if [ $crashed -eq 1 ] || ! grep -q "\[DSIT\] DONE" "$RESULT_LOG"; then
  echo "▸ Crash buffer:"
  adb logcat -d -b crash | tee "$LOG_DIR/android-crash.log" | tail -40 || true
fi

report_summary "$RESULT_LOG" "Android (API $(device_prop ro.build.version.sdk), page size $PAGE_SIZE)"
