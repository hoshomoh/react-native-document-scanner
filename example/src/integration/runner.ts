/**
 * Minimal on-device test runner for the integration suite.
 *
 * Every line it logs starts with `[DSIT]` so the CI scripts
 * (scripts/integration/run-ios.sh, run-android.sh) can pick results out of
 * the device log:
 *   [DSIT] START total=<n>
 *   [DSIT] PASS <name> (<ms>ms)
 *   [DSIT] FAIL <name> (<ms>ms): <message>
 *   [DSIT] SKIP <name>: <reason>
 *   [DSIT] DONE passed=<n> failed=<n> skipped=<n>
 */

export interface TestContext {
  /** True when running on the iOS Simulator / Android emulator (set by the deep link). */
  simulator: boolean;
}

export interface TestCase {
  name: string;
  run: (ctx: TestContext) => Promise<void>;
  /** Return a reason to skip on this device, or undefined to run. */
  skip?: (ctx: TestContext) => string | undefined;
}

export type TestStatus = 'pass' | 'fail' | 'skip';

export interface TestOutcome {
  name: string;
  status: TestStatus;
  ms: number;
  message?: string;
}

export class AssertionError extends Error {}

/** Per-test limit; generous because the first OCR call loads models. */
const TEST_TIMEOUT_MS = 90_000;

export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new AssertionError(message);
  }
}

export function assertEqual<T>(actual: T, expected: T, what: string): void {
  if (actual !== expected) {
    throw new AssertionError(
      `${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
    );
  }
}

/** Upper-cases and collapses whitespace so OCR spacing differences don't matter. */
export function normalize(text: string | undefined): string {
  return (text ?? '').toUpperCase().replace(/\s+/g, ' ');
}

export function assertContains(
  text: string | undefined,
  needle: string,
  what: string
): void {
  const haystack = normalize(text);
  if (!haystack.includes(normalize(needle))) {
    throw new AssertionError(
      `${what}: expected to contain ${JSON.stringify(needle)}, got ${JSON.stringify(
        haystack.slice(0, 300)
      )}`
    );
  }
}

/** Asserts that `promise` rejects with the given error code. */
export async function assertRejects(
  promise: Promise<unknown>,
  code: string,
  messageIncludes?: string
): Promise<void> {
  try {
    await promise;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    assertEqual(err.code, code, 'error.code');
    if (messageIncludes) {
      assert(
        (err.message ?? '').includes(messageIncludes),
        `error.message should include ${JSON.stringify(messageIncludes)}, got ${JSON.stringify(err.message)}`
      );
    }
    return;
  }
  throw new AssertionError(`expected rejection with ${code}, but it resolved`);
}

function log(line: string) {
  // console.log reaches os_log (iOS) and logcat tag ReactNativeJS (Android) in release builds.
  console.log(`[DSIT] ${line}`);
}

export async function runTests(
  tests: TestCase[],
  ctx: TestContext,
  onProgress?: (outcome: TestOutcome) => void
): Promise<TestOutcome[]> {
  const outcomes: TestOutcome[] = [];
  log(`START total=${tests.length}`);

  for (const test of tests) {
    const skipReason = test.skip?.(ctx);
    if (skipReason) {
      const outcome: TestOutcome = {
        name: test.name,
        status: 'skip',
        ms: 0,
        message: skipReason,
      };
      log(`SKIP ${test.name}: ${skipReason}`);
      outcomes.push(outcome);
      onProgress?.(outcome);
      continue;
    }

    const started = Date.now();
    let outcome: TestOutcome;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // A hung native call must fail its test, not stall the whole suite.
      await Promise.race([
        test.run(ctx),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new AssertionError(`timed out after ${TEST_TIMEOUT_MS / 1000}s`)
              ),
            TEST_TIMEOUT_MS
          );
        }),
      ]);
      outcome = { name: test.name, status: 'pass', ms: Date.now() - started };
      log(`PASS ${test.name} (${outcome.ms}ms)`);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      outcome = {
        name: test.name,
        status: 'fail',
        ms: Date.now() - started,
        message,
      };
      // Keep each log line short: logcat truncates long messages.
      log(`FAIL ${test.name} (${outcome.ms}ms): ${message.slice(0, 900)}`);
    }
    clearTimeout(timer);
    outcomes.push(outcome);
    onProgress?.(outcome);
  }

  const count = (s: TestStatus) =>
    outcomes.filter((o) => o.status === s).length;
  log(
    `DONE passed=${count('pass')} failed=${count('fail')} skipped=${count('skip')}`
  );
  return outcomes;
}
