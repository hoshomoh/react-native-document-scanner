/**
 * scripts/integration/*.sh grep the device log for `[DSIT]` lines and wait for
 * `[DSIT] DONE … failed=<n>`, so DONE is logged even if the runner itself throws.
 */

export interface TestContext {
  simulator: boolean;
  automated: boolean;
}

export interface TestCase {
  name: string;
  run: (ctx: TestContext) => Promise<void>;
  skip?: (ctx: TestContext) => string | undefined;
  /** Leaves the app unusable for later tests (e.g. scanner UI open). */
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

/** The first OCR call loads models. */
const TEST_TIMEOUT_MS = 90_000;

/** logcat truncates long lines. */
const MAX_LOGGED_MESSAGE = 900;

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

export function countOutcomes(outcomes: TestOutcome[]) {
  const count = (status: TestStatus) =>
    outcomes.filter((o) => o.status === status).length;
  return {
    passed: count('pass'),
    failed: count('fail'),
    skipped: count('skip'),
  };
}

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

export function orderTests(tests: TestCase[]): TestCase[] {
  return [
    ...tests.filter((t) => !t.terminal),
    ...tests.filter((t) => t.terminal),
  ];
}

function log(line: string) {
  // Release builds route console.log to os_log (iOS) and logcat tag ReactNativeJS (Android).
  console.log(`[DSIT] ${line}`);
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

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
    const message = errorMessage(e);
    log(`FAIL runner: ${message.slice(0, MAX_LOGGED_MESSAGE)}`);
    outcomes.push({ name: 'runner', status: 'fail', ms: 0, message });
  }
  const { passed, failed, skipped } = countOutcomes(outcomes);
  log(`DONE passed=${passed} failed=${failed} skipped=${skipped}`);
  return outcomes;
}

let activeRun: Promise<TestOutcome[]> | null = null;

/** Parallel runs would interleave their [DSIT] lines. */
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
