import * as React from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  runTestsExclusively,
  statusLabel,
  type TestContext,
  type TestOutcome,
} from './runner';
import { TESTS } from './tests';

const COLORS = { pass: '#1a7f37', fail: '#cf222e', skip: '#6e7781' } as const;

/** Runs the suite and collects outcomes as they arrive. */
function useTestRun(context: TestContext) {
  const [outcomes, setOutcomes] = React.useState<TestOutcome[]>([]);
  const [done, setDone] = React.useState(false);

  React.useEffect(() => {
    let mounted = true;
    runTestsExclusively(TESTS, context, (outcome) => {
      if (mounted) {
        setOutcomes((prev) => [...prev, outcome]);
      }
    }).finally(() => {
      if (mounted) {
        setDone(true);
      }
    });
    return () => {
      mounted = false;
    };
  }, [context]);

  return { outcomes, done };
}

/**
 * Runs the on-device integration suite as soon as it mounts and lists the outcomes.
 * Opened by the CI launcher (see ./launch.ts) or the "Run integration tests" button.
 * Back appears once the run has finished, so a run is never left half-shown.
 */
export function IntegrationScreen({
  context,
  onClose,
}: {
  context: TestContext;
  onClose: () => void;
}) {
  const { outcomes, done } = useTestRun(context);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title} testID="integration-status">
          {statusLabel(outcomes, done, TESTS.length)}
        </Text>
        {done ? (
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            hitSlop={8}
            testID="integration-back"
          >
            <Text style={styles.back}>Back</Text>
          </Pressable>
        ) : null}
      </View>
      <FlatList
        data={outcomes}
        keyExtractor={(o) => o.name}
        renderItem={({ item }) => <OutcomeRow outcome={item} />}
      />
    </View>
  );
}

function OutcomeRow({ outcome }: { outcome: TestOutcome }) {
  return (
    <View style={styles.row}>
      <Text style={[styles.status, { color: COLORS[outcome.status] }]}>
        {outcome.status.toUpperCase()}
      </Text>
      <View style={styles.body}>
        <Text style={styles.name}>{outcome.name}</Text>
        {outcome.message ? (
          <Text style={styles.message}>{outcome.message}</Text>
        ) : null}
      </View>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  title: { flex: 1, fontSize: 20, fontWeight: '700' },
  back: { fontSize: 17, fontWeight: '600', color: '#5856D6' },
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
