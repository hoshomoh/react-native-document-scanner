#!/usr/bin/env bash
# Runs the on-device integration suite on a connected Android emulator/device
# against a Release build (bundled JS and assets).
#
#   scripts/integration/run-android.sh
#
# Env: SKIP_BUILD=1 reuses the last APK. ABI=<abi> (default: the device's ABI).
#      TIMEOUT=<seconds> (default 900). ANDROID_SERIAL selects the device.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
TIMEOUT="${TIMEOUT:-900}"
PACKAGE="com.documentscannerexample"
APK="$ROOT/example/android/app/build/outputs/apk/release/app-release.apk"
LOG_FILE="$(mktemp -t dsit-android)"

adb wait-for-device
until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; do sleep 2; done
ABI="${ABI:-$(adb shell getprop ro.product.cpu.abi | tr -d '\r')}"
PAGE_SIZE="$(adb shell getconf PAGE_SIZE 2>/dev/null | tr -d '\r' || echo '?')"
echo "▸ Device: $(adb shell getprop ro.product.model | tr -d '\r')  API $(adb shell getprop ro.build.version.sdk | tr -d '\r')  ABI $ABI  page size $PAGE_SIZE"

if [ "${SKIP_BUILD:-0}" != "1" ]; then
  echo "▸ Building release APK for $ABI"
  # React Native's bundle task does not track asset *content*, so regenerate the
  # bundle and its resources to avoid testing stale fixtures.
  rm -rf "$ROOT/example/android/app/build/generated/res/react" \
         "$ROOT/example/android/app/build/generated/assets/react"
  (cd "$ROOT/example/android" && ./gradlew assembleRelease \
    -PreactNativeArchitectures="$ABI" --console=plain -q)
fi

echo "▸ Installing"
adb install -r -d "$APK" >/dev/null

LOG_PID=""
cleanup() { [ -n "$LOG_PID" ] && kill "$LOG_PID" 2>/dev/null || true; }
trap cleanup EXIT

adb shell am force-stop "$PACKAGE"
adb logcat -c
adb logcat -v raw ReactNativeJS:I '*:S' >"$LOG_FILE" 2>&1 &
LOG_PID=$!

echo "▸ Launching docscannerexample://integration"
adb shell am start -W -a android.intent.action.VIEW \
  -d "docscannerexample://integration?simulator=1" "$PACKAGE" >/dev/null

deadline=$((SECONDS + TIMEOUT))
until grep -q "\[DSIT\] DONE" "$LOG_FILE"; do
  if [ $SECONDS -ge $deadline ]; then
    echo "✖ Timed out after ${TIMEOUT}s"
    grep -o "\[DSIT\].*" "$LOG_FILE" || true
    adb logcat -d -b crash | tail -40 || true
    exit 1
  fi
  sleep 2
done
sleep 1

grep -o "\[DSIT\].*" "$LOG_FILE" | awk '!seen[$0]++'
summary="$(grep -o "\[DSIT\] DONE.*" "$LOG_FILE" | tail -1)"
if echo "$summary" | grep -q "failed=0"; then
  echo "✔ Android integration suite passed"
else
  echo "✖ Android integration suite failed"
  exit 1
fi
