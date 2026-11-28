#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
# shellcheck source=scripts/integration/common.sh
source "$ROOT/scripts/integration/common.sh"

DEVICE_TYPE="${1:-iPhone 17}"
DERIVED="$ROOT/example/ios/build/integration"
APP="$DERIVED/Build/Products/Release-iphonesimulator/DocumentScannerExample.app"
LOG_DIR="$ROOT/example/ios/build/integration-logs"
LOG_PREDICATE='eventMessage CONTAINS "[DSIT]"'

# The regex skips device-specific runtimes such as "...SimRuntime.iOS-27-2-iPhone19-4".
find_runtime() {
  xcrun simctl list runtimes -j | python3 -c '
import json, re, sys
want = sys.argv[1]
generic = re.compile(r"SimRuntime\.iOS-\d+(-\d+)*$")
rts = [r for r in json.load(sys.stdin)["runtimes"]
       if r["platform"] == "iOS" and r["isAvailable"] and generic.search(r["identifier"])
       and want in r["identifier"]]
rts.sort(key=lambda r: [int(x) for x in r["version"].split(".")])
print(rts[-1]["identifier"] if rts else "")' "$1"
}

RUNTIME="$(find_runtime "${2:-}")"
if [ -z "$RUNTIME" ]; then
  echo "✖ No installed iOS simulator runtime matches '${2:-}'"
  xcrun simctl list runtimes
  exit "$EXIT_RUNTIME_MISSING"
fi

echo "▸ Device: $DEVICE_TYPE  Runtime: $RUNTIME"
STREAM_LOG="$(make_temp_file dsit-ios-stream)"
UDID="$(xcrun simctl create "dsit-$(date +%s)" "$DEVICE_TYPE" "$RUNTIME")"
LOG_PID=""
cleanup() {
  if [ -n "$LOG_PID" ]; then kill "$LOG_PID" 2>/dev/null || true; fi
  xcrun simctl shutdown "$UDID" >/dev/null 2>&1 || true
  xcrun simctl delete "$UDID" >/dev/null 2>&1 || true
  rm -f "$STREAM_LOG"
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

# RCTLog writes JS console output to os_log.
xcrun simctl spawn "$UDID" log stream --level info --style compact \
  --predicate "$LOG_PREDICATE" >"$STREAM_LOG" 2>&1 &
LOG_PID=$!
sleep 3

# The list is captured first: piped into `grep -q` under pipefail, launchctl
# gets SIGPIPE when grep stops at the first match, and the check reads false.
app_is_running() {
  local services
  services="$(xcrun simctl spawn "$UDID" launchctl list 2>/dev/null || true)"
  grep -qF "$IOS_BUNDLE_ID" <<<"$services"
}

echo "▸ Launching the integration suite"
# Not a deep link: `simctl openurl` shows an "Open in app?" prompt that cannot be
# answered headlessly. RN's Settings API reads the launch argument.
xcrun simctl launch "$UDID" "$IOS_BUNDLE_ID" -dsitIntegration simulator >/dev/null
launched_at=$SECONDS

crashed=0
deadline=$((SECONDS + TIMEOUT))
until grep -q "\[DSIT\] DONE" "$STREAM_LOG"; do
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

# The live stream can miss lines emitted before it attached; re-read the
# complete record from the simulator's log store.
mkdir -p "$LOG_DIR"
RESULT_LOG="$LOG_DIR/ios-${RUNTIME##*.}.log"
xcrun simctl spawn "$UDID" log show --last 30m --info --style compact \
  --predicate "$LOG_PREDICATE" >"$RESULT_LOG" 2>&1 || cp "$STREAM_LOG" "$RESULT_LOG"

print_suite_lines "$RESULT_LOG"

if [ $crashed -eq 1 ]; then
  # shellcheck disable=SC2012  # crash report names are fixed ASCII; ls -t gives the newest
  report="$(ls -t "$HOME"/Library/Logs/DiagnosticReports/DocumentScannerExample* 2>/dev/null | head -1 || true)"
  if [ -n "$report" ]; then
    echo "▸ Crash report: $report"
    cp "$report" "$LOG_DIR/"
    head -60 "$report"
  fi
fi

report_summary "$RESULT_LOG" "$RUNTIME"
