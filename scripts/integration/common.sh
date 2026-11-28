#!/usr/bin/env bash
# shellcheck disable=SC2034  # variables are used by the scripts that source this file

# Example app identifiers. Keep in sync with:
#   iOS:     PRODUCT_BUNDLE_IDENTIFIER in example/ios/DocumentScannerExample.xcodeproj
#   Android: applicationId in example/android/app/build.gradle,
#            ANDROID_PACKAGE in example/src/integration/fixtures.ts
IOS_BUNDLE_ID="org.reactjs.native.example.DocumentScannerExample"
ANDROID_PACKAGE="com.documentscannerexample"

# .github/workflows/integration.yml matches 78 literally to report "could not
# run" as a warning instead of a failure.
EXIT_RUNTIME_MISSING=78

# Seconds.
TIMEOUT="${TIMEOUT:-900}"

LAUNCH_GRACE_SECONDS=20

# Not `mktemp -t`: GNU and BSD mktemp differ on it.
make_temp_file() {
  mktemp "${TMPDIR:-/tmp}/$1.XXXXXX"
}

print_suite_lines() {
  grep -o "\[DSIT\].*" "$1" | awk '!seen[$0]++' || true
}

report_summary() {
  local log_file="$1" label="$2" summary
  summary="$(grep -o "\[DSIT\] DONE.*" "$log_file" | tail -1 || true)"
  if grep -q "failed=0" <<<"$summary"; then
    echo "✔ Integration suite passed on $label"
    return 0
  fi
  echo "✖ Integration suite failed on $label"
  return 1
}
