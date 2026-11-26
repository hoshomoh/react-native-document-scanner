import * as React from 'react';
import { Linking, Platform, Settings } from 'react-native';
import type { TestContext } from './runner';

/** Deep link that starts the suite: `docscannerexample://integration[?simulator=1]`. */
const INTEGRATION_LINK = 'docscannerexample://integration';

/**
 * iOS launch argument that starts the suite: `-dsitIntegration simulator`.
 * Used by CI instead of the deep link, because `simctl openurl` shows an
 * "Open in app?" prompt that cannot be answered headlessly. React Native's
 * Settings API reads launch arguments through NSUserDefaults.
 */
const IOS_LAUNCH_ARGUMENT = 'dsitIntegration';

/** Parses the deep link into a test context, or null when it is not ours. */
export function contextFromLink(
  url: string | null | undefined
): TestContext | null {
  if (!url?.startsWith(INTEGRATION_LINK)) {
    return null;
  }
  return { simulator: /[?&]simulator=1\b/.test(url) };
}

/** Reads the iOS launch argument into a test context, or null when absent. */
function contextFromLaunchArgument(): TestContext | null {
  if (Platform.OS !== 'ios') {
    return null;
  }
  const value = Settings.get(IOS_LAUNCH_ARGUMENT);
  return value ? { simulator: value === 'simulator' } : null;
}

/**
 * Returns a test context when the app was launched to run the integration
 * suite (launch argument or deep link), and null otherwise.
 *
 * Only the first request counts: later deep links while the suite runs are
 * ignored, so a second run can never start in parallel.
 */
export function useIntegrationLaunch(): [
  TestContext | null,
  (ctx: TestContext) => void,
] {
  const [context, setContext] = React.useState<TestContext | null>(
    contextFromLaunchArgument
  );

  const start = React.useCallback((ctx: TestContext) => {
    setContext((current) => current ?? ctx);
  }, []);

  React.useEffect(() => {
    Linking.getInitialURL().then((url) => {
      const ctx = contextFromLink(url);
      if (ctx) {
        start(ctx);
      }
    });
    const subscription = Linking.addEventListener('url', ({ url }) => {
      const ctx = contextFromLink(url);
      if (ctx) {
        start(ctx);
      }
    });
    return () => subscription.remove();
  }, [start]);

  return [context, start];
}
