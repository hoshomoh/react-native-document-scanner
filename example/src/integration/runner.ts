/**
 * Minimal on-device test runner for the integration suite.
 *
 * Every line it logs starts with `[DSIT]` so the CI scripts
 * (scripts/integration/run-ios.sh, run-android.sh) can pick results out of
 * the device log:
 *   [DSIT] START total=<n> simulator=<bool> automated=<bool>
 *   [DSIT] PASS <name> (<ms>ms)
 *   [DSIT] FAIL <name> (<ms>ms): <message>
 *   [DSIT] SKIP <name>: <reason>
 *   [DSIT] DONE passed=<n> failed=<n> skipped=<n>
 *
 * DONE is always logged, even if the runner itself breaks, so CI never waits
 * for its full timeout because of a harness bug.
 */

export interface TestContext {
  /** True when running on the iOS Simulator / Android emulator (set by the launcher). */
  simulator: boolean;
  /**
   * True when a script started the run (launch argument or deep link); false
   * when a person tapped "Run integration tests". Tests that leave system UI
   * on screen only run when automated.
   */
  automated: boolean;
}

export interface TestCase {
  name: string;
  run: (ctx: TestContext) => Promise<void>;
  /** Return a reason to skip on this device, or undefined to run. */
  skip?: (ctx: TestContext) => string | undefined;
  /**
   * The test leaves the app in a state later tests cannot run in (e.g. the
   * scanner UI stays open). Terminal tests always run after all others.
   */
  terminal?: boolean;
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

/** logcat truncates long lines, so failure messages are cut to this length. */
const MAX_LOGGED_MESSAGE = 900;

/* ------------------------------------------------------------------------- */
/* Assertions                                                                */
/* ------------------------------------------------------------------------- */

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

/** Asserts that `promise` rejects with the given error code (and message fragment). */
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

/* ------------------------------------------------------------------------- */
/* Outcome helpers (used by the runner and the results screen)               */
/* ------------------------------------------------------------------------- */

export function countOutcomes(outcomes: TestOutcome[]) {
  const count = (status: TestStatus) =>
    outcomes.filter((o) => o.status === status).length;
  return {
    passed: count('pass'),
    failed: count('fail'),
    skipped: count('skip'),
  };
}

/** One-line summary for the results screen. */
export function statusLabel(
  outcomes: TestOutcome[],
  done: boolean,
  total: number
): string {
  if (!done) {
    return `Running ${Math.min(outcomes.length + 1, total)} / ${total}…`;
  }
  const { passed, failed } = countOutcomes(outcomes);
  return failed === 0
    ? `All ${passed} tests passed`
    : `${failed} failed, ${passed} passed`;
}

/** Non-terminal tests first (in declared order), then terminal ones. */
export function orderTests(tests: TestCase[]): TestCase[] {
  return [
    ...tests.filter((t) => !t.terminal),
    ...tests.filter((t) => t.terminal),
  ];
}

/* ------------------------------------------------------------------------- */
/* Running                                                                   */
/* ------------------------------------------------------------------------- */

function log(line: string) {
  // console.log reaches os_log (iOS) and logcat tag ReactNativeJS (Android) in release builds.
  console.log(`[DSIT] ${line}`);
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Rejects after TEST_TIMEOUT_MS so a hung native call fails its test instead of stalling the suite. */
async function withTimeout(work: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new AssertionError(`timed out after ${TEST_TIMEOUT_MS / 1000}s`)
        ),
      TEST_TIMEOUT_MS
    );
  });
  try {
    await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function runOne(test: TestCase, ctx: TestContext): Promise<TestOutcome> {
  const started = Date.now();
  try {
    const skipReason = test.skip?.(ctx);
    if (skipReason) {
      log(`SKIP ${test.name}: ${skipReason}`);
      return { name: test.name, status: 'skip', ms: 0, message: skipReason };
    }
    await withTimeout(test.run(ctx));
    const ms = Date.now() - started;
    log(`PASS ${test.name} (${ms}ms)`);
    return { name: test.name, status: 'pass', ms };
  } catch (e) {
    const ms = Date.now() - started;
    const message = errorMessage(e);
    log(`FAIL ${test.name} (${ms}ms): ${message.slice(0, MAX_LOGGED_MESSAGE)}`);
    return { name: test.name, status: 'fail', ms, message };
  }
}

async function runAll(
  tests: TestCase[],
  ctx: TestContext,
  onProgress?: (outcome: TestOutcome) => void
): Promise<TestOutcome[]> {
  const outcomes: TestOutcome[] = [];
  try {
    const ordered = orderTests(tests);
    log(
      `START total=${ordered.length} simulator=${ctx.simulator} automated=${ctx.automated}`
    );
    for (const test of ordered) {
      const outcome = await runOne(test, ctx);
      outcomes.push(outcome);
      onProgress?.(outcome);
    }
  } catch (e) {
    // A bug in the runner or a progress callback: report it as a failure.
    const message = errorMessage(e);
    log(`FAIL runner: ${message.slice(0, MAX_LOGGED_MESSAGE)}`);
    outcomes.push({ name: 'runner', status: 'fail', ms: 0, message });
  }
  const { passed, failed, skipped } = countOutcomes(outcomes);
  log(`DONE passed=${passed} failed=${failed} skipped=${skipped}`);
  return outcomes;
}

let activeRun: Promise<TestOutcome[]> | null = null;

/**
 * Runs the suite, one run at a time. A call while a run is in progress (e.g.
 * another deep link) returns that run instead of starting a parallel one whose
 * log lines would interleave with it. Once a run finishes, the next call
 * starts a fresh one.
 */
export function runTestsExclusively(
  tests: TestCase[],
  ctx: TestContext,
  onProgress?: (outcome: TestOutcome) => void
): Promise<TestOutcome[]> {
  activeRun ??= runAll(tests, ctx, onProgress).finally(() => {
    activeRun = null;
  });
  return activeRun;
}
