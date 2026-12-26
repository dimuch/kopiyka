import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { SavingsGoal } from '@/api/types';
import { useThemedStyles } from '@/appearance/AppearanceContext';
import { useSession } from '@/auth/AuthContext';
import { Card } from '@/components/Card';
import { EmptyMonth } from '@/components/EmptyMonth';
import { IconButton } from '@/components/IconButton';
import { LoadState } from '@/components/LoadState';
import { MonthSwitcher } from '@/components/MonthSwitcher';
import { ScreenHeader } from '@/components/ScreenHeader';
import { useTabBarRoom } from '@/components/TabBar';
import { Text } from '@/components/Text';
import { TileRow } from '@/components/TileRow';
import { UndoToast, useToastRoom } from '@/components/UndoToast';
import { balanceText, goalTileKey, movedText, savingsTotals } from '@/data/savingsFigures';
import { tabTitle } from '@/data/tabItems';
import { useUndoOffer } from '@/data/undo';
import { useSavings } from '@/data/useSavings';
import { kyivMonth, monthName, toCents } from '@/format';
import { parseMonthParam } from '@/linkParams';
import { usePushOnce } from '@/pushOnce';
import { type Palette, space } from '@/theme';

/**
 * The ledger's savings goals with what each held at a month's end (brief 139d). The month lives in the route
 * (`/savings?month=2026-11`), like Budget's. It only picks the figures: a goal can change whatever month is shown.
 */
export default function Savings() {
  const styles = useThemedStyles(makeStyles);
  const barRoom = useTabBarRoom();
  const toastRoom = useToastRoom();
  const pushOnce = usePushOnce();
  const { ledger } = useSession();
  const params = useLocalSearchParams<{ month?: string | string[] }>();
  const [thisMonth] = useState(() => kyivMonth(new Date()));
  // A missing or malformed month opens the current one.
  const month = parseMonthParam(params.month) ?? thisMonth;
  const { goals, error, reload } = useSavings(ledger.ledgerId, month);
  // An entry's Undo comes here when its goal's page is gone, or was never open.
  const toast = useUndoOffer(reload);
  const addGoal = () => pushOnce({ pathname: '/goal-form', params: { month } });

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScreenHeader
        title={
          <MonthSwitcher
            title={tabTitle('savings')}
            month={month}
            onChange={(next) => router.setParams({ month: next })}
          />
        }
        // Like Budget's "+": nothing shows before the goals load.
        trailing={goals ? <IconButton icon="plus" label="Add a goal" tone="accent" onPress={addGoal} /> : null}
      />

      <ScrollView
        style={[styles.scroll, { marginBottom: toast.offer ? toastRoom : barRoom }]}
        contentContainerStyle={styles.content}
      >
        <LoadState
          data={goals}
          error={error}
          onRetry={reload}
          loadMessage="Couldn’t load your savings. Check your connection and try again."
          spinnerStyle={styles.loading}
        >
          {(goals) =>
            goals.length === 0 ? (
              <EmptyMonth text="No savings goals yet" action={{ label: 'Add a goal', onPress: addGoal, busy: false }} />
            ) : (
              <>
                <TotalCard goals={goals} month={month} />
                <View style={styles.list}>
                  {goals.map((goal) => {
                    const balanceCents = toCents(goal.balanceEur);
                    const balance = balanceText(balanceCents);
                    const [addedCents, usedCents] = [toCents(goal.addedEur), toCents(goal.usedEur)];
                    const moved = addedCents || usedCents ? movedText(addedCents, usedCents, month) : null;
                    return (
                      <TileRow
                        key={goal.goalId}
                        tileKey={goalTileKey(goal.goalId)}
                        name={goal.name}
                        icon={goal.icon}
                        amount={balance}
                        amountColor={balanceCents < 0 ? 'danger' : undefined}
                        label={`${goal.name}, ${balance}` + (moved ? `, ${moved}` : '')}
                        onPress={() => pushOnce({ pathname: '/goal/[goalId]', params: { goalId: goal.goalId, month } })}
                        // In an ended month too: it adds to today.
                        action={
                          <IconButton
                            icon="plus"
                            label={`Add money to ${goal.name}`}
                            tone="accent"
                            onPress={() =>
                              pushOnce({ pathname: '/savings-entry', params: { goalId: goal.goalId, month } })
                            }
                          />
                        }
                      >
                        {moved && (
                          <Text variant="caption" color="muted" tabular>
                            {moved}
                          </Text>
                        )}
                      </TileRow>
                    );
                  })}
                </View>
              </>
            )
          }
        </LoadState>
      </ScrollView>
      {toast.offer ? <UndoToast offer={toast.offer} onUndo={toast.restore} /> : null}
    </SafeAreaView>
  );
}

/** Everything saved by the month's end, and what was added and used in it: one screen-reader stop each. */
function TotalCard({ goals, month }: { goals: SavingsGoal[]; month: string }) {
  const styles = useThemedStyles(makeStyles);
  const { savedCents, addedCents, usedCents } = savingsTotals(goals);
  const title = `Saved by the end of ${monthName(month)}`;
  const saved = balanceText(savedCents);
  return (
    <Card padding="padded" style={styles.card}>
      <View accessible accessibilityLabel={`${title}, ${saved}`} style={styles.card}>
        <Text variant="labelRegular" color="muted">
          {title}
        </Text>
        <Text variant="amountLg" color={savedCents < 0 ? 'danger' : 'text'}>
          {saved}
        </Text>
      </View>
      <Text variant="labelRegular" color="muted" tabular>
        {movedText(addedCents, usedCents, month)}
      </Text>
    </Card>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: space.xl, paddingTop: space.xl },
    // Out to the screen's edges, with the gutter inside, so the scroll view doesn't clip the cards' side shadows.
    scroll: { marginHorizontal: -space.xl },
    // The 8pt under the last card keeps its shadow from being cut at the scroll view's edge.
    content: { gap: space.lg, paddingTop: space.xs, paddingBottom: space.sm, paddingHorizontal: space.xl },
    loading: { marginTop: space.xxl },
    card: { gap: space.xs },
    list: { gap: space.sm },
  });
