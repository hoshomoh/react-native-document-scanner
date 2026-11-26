#!/usr/bin/env bash
# Shared settings for the integration scripts. Sourced, not executed.
# shellcheck disable=SC2034  # variables are used by the scripts that source this file

# Example app identifiers. Keep in sync with:
#   iOS:     PRODUCT_BUNDLE_IDENTIFIER in example/ios/DocumentScannerExample.xcodeproj
#   Android: applicationId in example/android/app/build.gradle,
#            ANDROID_PACKAGE in example/src/integration/fixtures.ts
IOS_BUNDLE_ID="org.reactjs.native.example.DocumentScannerExample"
ANDROID_PACKAGE="com.documentscannerexample"

# Exit code meaning "the requested simulator runtime is not installed" — distinct
# from any failure, so CI can tell "could not run" from "ran and failed".
EXIT_RUNTIME_MISSING=78

# How long to wait for "[DSIT] DONE" before giving up (seconds).
TIMEOUT="${TIMEOUT:-900}"

# The app gets this long to start before a missing process counts as a crash.
LAUNCH_GRACE_SECONDS=20

# Creates a temp file portably (GNU and BSD mktemp differ on `-t`).
make_temp_file() {
  mktemp "${TMPDIR:-/tmp}/$1.XXXXXX"
}

# Prints the suite's lines (deduplicated, in order) from a log file.
print_suite_lines() {
  grep -o "\[DSIT\].*" "$1" | awk '!seen[$0]++' || true
}

# Exits 0 when the log contains a DONE line with failed=0, 1 otherwise.
report_summary() {
  local log_file="$1" label="$2" summary
  summary="$(grep -o "\[DSIT\] DONE.*" "$log_file" | tail -1 || true)"
  if echo "$summary" | grep -q "failed=0"; then
    echo "✔ Integration suite passed on $label"
    return 0
  fi
  echo "✖ Integration suite failed on $label"
  return 1
}
