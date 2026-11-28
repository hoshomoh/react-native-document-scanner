import * as React from 'react';
import { Linking, Platform, Settings } from 'react-native';
import type { TestContext } from './runner';

const INTEGRATION_LINK = 'docscannerexample://integration';

/**
 * CI passes `-dsitIntegration simulator`, which Settings reads via NSUserDefaults;
 * `simctl openurl` would show an "Open in app?" prompt that cannot be answered headlessly.
 */
const IOS_LAUNCH_ARGUMENT = 'dsitIntegration';

/** Set to "simulator" by AppDelegate in Simulator builds; a string because Settings returns `true` as 1. */
const IOS_DEVICE_KIND = 'dsitDeviceKind';

/** Android reports `simulator: false` because only iOS tests read it. */
export function contextForThisDevice(): TestContext {
  return {
    simulator:
      Platform.OS === 'ios' && Settings.get(IOS_DEVICE_KIND) === 'simulator',
    automated: false,
  };
}

export function contextFromLink(
  url: string | null | undefined
): TestContext | null {
  if (!url?.startsWith(INTEGRATION_LINK)) {
    return null;
  }
  return { simulator: /[?&]simulator=1\b/.test(url), automated: true };
}

function contextFromLaunchArgument(): TestContext | null {
  if (Platform.OS !== 'ios') {
    return null;
  }
  const value = Settings.get(IOS_LAUNCH_ARGUMENT);
  return value ? { simulator: value === 'simulator', automated: true } : null;
}

export function useIntegrationLaunch(): [
  TestContext | null,
  (ctx: TestContext) => void,
  () => void,
] {
  const [context, setContext] = React.useState<TestContext | null>(
    contextFromLaunchArgument
  );

  const start = React.useCallback((ctx: TestContext) => {
    setContext((current) => current ?? ctx);
  }, []);

  const close = React.useCallback(() => setContext(null), []);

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

  return [context, start, close];
}
