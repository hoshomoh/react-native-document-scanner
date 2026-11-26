#!/usr/bin/env bash
# Runs the on-device integration suite on an iOS Simulator against a Release build.
#
#   scripts/integration/run-ios.sh [device-type] [runtime-id]
#
#   device-type  Simulator device type name. Default: "iPhone 17".
#   runtime      Simulator runtime identifier (com.apple.CoreSimulator.SimRuntime.iOS-18-4)
#                or a fragment ("iOS-18" picks the newest 18.x). Default: newest installed.
#
# Env: SKIP_BUILD=1 reuses the last build. TIMEOUT=<seconds> (default 900).
# A fresh simulator is created for the run and deleted afterwards.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DEVICE_TYPE="${1:-iPhone 17}"
# Runtime: a full identifier, or a fragment such as "iOS-18" (newest match), or empty (newest iOS).
RUNTIME="$(xcrun simctl list runtimes -j | python3 -c '
import json, re, sys
want = sys.argv[1]
# Skip device-specific runtimes such as "...SimRuntime.iOS-27-2-iPhone19-4".
generic = re.compile(r"SimRuntime\.iOS-\d+(-\d+)*$")
rts = [r for r in json.load(sys.stdin)["runtimes"]
       if r["platform"] == "iOS" and r["isAvailable"] and generic.search(r["identifier"])]
rts.sort(key=lambda r: [int(x) for x in r["version"].split(".")])
rts = [r for r in rts if want in r["identifier"]]
print(rts[-1]["identifier"] if rts else "")' "${2:-}")"
if [ -z "$RUNTIME" ]; then
  echo "✖ No installed iOS simulator runtime matches '${2:-}'"
  xcrun simctl list runtimes
  exit 2
fi
TIMEOUT="${TIMEOUT:-900}"
BUNDLE_ID="org.reactjs.native.example.DocumentScannerExample"
DERIVED="$ROOT/example/ios/build/integration"
APP="$DERIVED/Build/Products/Release-iphonesimulator/DocumentScannerExample.app"
LOG_FILE="$(mktemp -t dsit-ios)"

echo "▸ Device: $DEVICE_TYPE  Runtime: $RUNTIME"
UDID="$(xcrun simctl create "dsit-$(date +%s)" "$DEVICE_TYPE" "$RUNTIME")"
LOG_PID=""
cleanup() {
  [ -n "$LOG_PID" ] && kill "$LOG_PID" 2>/dev/null || true
  xcrun simctl shutdown "$UDID" >/dev/null 2>&1 || true
  xcrun simctl delete "$UDID" >/dev/null 2>&1 || true
}
trap cleanup EXIT

xcrun simctl boot "$UDID"
xcrun simctl bootstatus "$UDID" -b >/dev/null

if [ "${SKIP_BUILD:-0}" != "1" ]; then
  echo "▸ Building Release for the simulator"
  (cd "$ROOT/example/ios" && xcodebuild \
    -workspace DocumentScannerExample.xcworkspace \
    -scheme DocumentScannerExample \
    -configuration Release \
    -sdk iphonesimulator \
    -destination "id=$UDID" \
    -derivedDataPath "$DERIVED" \
    build -quiet)
fi

echo "▸ Installing"
xcrun simctl install "$UDID" "$APP"

# Stream the app's JS console output (RCTLog → os_log) and keep only suite lines.
xcrun simctl spawn "$UDID" log stream --level info --style compact \
  --predicate 'eventMessage CONTAINS "[DSIT]"' >"$LOG_FILE" 2>&1 &
LOG_PID=$!
sleep 3

echo "▸ Launching the integration suite"
# A launch argument (read by RN's Settings API) instead of a deep link: `simctl openurl`
# shows an "Open in app?" prompt that cannot be answered headlessly.
xcrun simctl launch "$UDID" "$BUNDLE_ID" -dsitIntegration simulator >/dev/null

deadline=$((SECONDS + TIMEOUT))
until grep -q "\[DSIT\] DONE" "$LOG_FILE"; do
  if [ $SECONDS -ge $deadline ]; then
    echo "✖ Timed out after ${TIMEOUT}s"
    grep -o "\[DSIT\].*" "$LOG_FILE" || true
    exit 1
  fi
  sleep 2
done
sleep 1

grep -o "\[DSIT\].*" "$LOG_FILE" | awk '!seen[$0]++'
summary="$(grep -o "\[DSIT\] DONE.*" "$LOG_FILE" | tail -1)"
if echo "$summary" | grep -q "failed=0"; then
  echo "✔ iOS integration suite passed on $RUNTIME"
else
  echo "✖ iOS integration suite failed on $RUNTIME"
  exit 1
fi
