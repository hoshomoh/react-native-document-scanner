import * as React from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { runTests, type TestContext, type TestOutcome } from './runner';
import { TESTS } from './tests';

const COLORS = { pass: '#1a7f37', fail: '#cf222e', skip: '#6e7781' } as const;

/**
 * Runs the on-device integration suite as soon as it mounts and lists the outcomes.
 * Opened by the `docscannerexample://integration` deep link (CI) or the
 * "Run integration tests" button in the example app.
 */
export function IntegrationScreen({ context }: { context: TestContext }) {
  const [outcomes, setOutcomes] = React.useState<TestOutcome[]>([]);
  const [done, setDone] = React.useState(false);

  React.useEffect(() => {
    let mounted = true;
    runTests(TESTS, context, (outcome) => {
      if (mounted) {
        setOutcomes((prev) => [...prev, outcome]);
      }
    }).finally(() => mounted && setDone(true));
    return () => {
      mounted = false;
    };
  }, [context]);

  const failed = outcomes.filter((o) => o.status === 'fail').length;
  const passed = outcomes.filter((o) => o.status === 'pass').length;

  return (
    <View style={styles.container}>
      <Text style={styles.title} testID="integration-status">
        {done
          ? failed === 0
            ? `All ${passed} tests passed`
            : `${failed} failed, ${passed} passed`
          : `Running ${outcomes.length + 1} / ${TESTS.length}…`}
      </Text>
      <FlatList
        data={outcomes}
        keyExtractor={(o) => o.name}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Text style={[styles.status, { color: COLORS[item.status] }]}>
              {item.status.toUpperCase()}
            </Text>
            <View style={styles.body}>
              <Text style={styles.name}>{item.name}</Text>
              {item.message ? (
                <Text style={styles.message}>{item.message}</Text>
              ) : null}
            </View>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingTop: 60,
    paddingHorizontal: 16,
    backgroundColor: '#fff',
  },
  title: { fontSize: 20, fontWeight: '700', marginBottom: 12 },
  row: {
    flexDirection: 'row',
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#d0d7de',
  },
  status: { width: 48, fontWeight: '700', fontSize: 12 },
  body: { flex: 1 },
  name: { fontSize: 14 },
  message: { fontSize: 12, color: '#57606a', marginTop: 2 },
});
