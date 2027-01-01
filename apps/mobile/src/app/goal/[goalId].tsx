import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAnnouncedError } from '@/announcedError';
import { ApiError } from '@/api/apiError';
import type { SavingsGoalEntries } from '@/api/types';
import { useThemedStyles } from '@/appearance/AppearanceContext';
import { useSession } from '@/auth/AuthContext';
import { backOr } from '@/closeToBudget';
import { Card, useCardStyle } from '@/components/Card';
import { CategoryTile } from '@/components/CategoryTile';
import { ErrorLine } from '@/components/ErrorLine';
import { GoalLoad } from '@/components/GoalLoad';
import { IconButton } from '@/components/IconButton';
import { LoadError } from '@/components/LoadError';
import { Pressable } from '@/components/Pressable';
import { ScreenHeader } from '@/components/ScreenHeader';
import { PageTabBar, useTabBarRoom } from '@/components/TabBar';
import { Text } from '@/components/Text';
import { UndoToast, useToastRoom } from '@/components/UndoToast';
import { expenseLocked } from '@/data/expenseLock';
import { goalRefusedText } from '@/data/goalForm';
import { offerGoalUndo } from '@/data/goalUndo';
import { deleteGoal } from '@/data/savings';
import { balanceText, goalTileKey, movesByDay } from '@/data/savingsFigures';
import { useUndoOffer } from '@/data/undo';
import { useGoal } from '@/data/useGoal';
import { eur, kyivToday, shortDate, toCents, uah } from '@/format';
import { parseIdParam, parseMonthParam } from '@/linkParams';
import { usePushOnce } from '@/pushOnce';
import { savingsTab } from '@/savingsTab';
import { type Palette, space } from '@/theme';

/**
 * A savings goal with all the money added to it and used from it (brief 139e), `/goal/4?month=2026-11`. The month is
 * only where Back goes: a goal isn't month data, so the page is the same from every month.
 */
export default function GoalScreen() {
  const styles = useThemedStyles(makeStyles);
  const params = useLocalSearchParams<{ goalId: string | string[]; month?: string | string[] }>();
  const goalId = parseIdParam(params.goalId);
  const month = parseMonthParam(params.month);
  return (
    <View style={styles.page}>
      <SafeAreaView style={styles.screen} edges={['top']}>
        {/* Checked before anything loads, so a bad link fetches nothing. */}
        {goalId !== null ? <GoalPage goalId={goalId} month={month} /> : <InvalidLink month={month} />}
      </SafeAreaView>
      <PageTabBar fallback="savings" />
    </View>
  );
}

function InvalidLink({ month }: { month: string | null }) {
  return (
    <>
      <ScreenHeader back={{ label: 'Back', onPress: () => backOr(savingsTab(month)) }} />
      <LoadError message="That link isn’t valid." />
    </>
  );
}

function GoalPage({ goalId, month }: { goalId: number; month: string | null }) {
  const styles = useThemedStyles(makeStyles);
  const { ledger } = useSession();
  const { value, error, reload } = useGoal(ledger.ledgerId, goalId);
  const toast = useUndoOffer(reload);
  const toastRoom = useToastRoom();
  const barRoom = useTabBarRoom();
  const pushOnce = usePushOnce();
  const goal = value?.goal;
  // The forms get the month too: after a reload there's no page to go back to on web.
  const link = month ? { goalId, month } : { goalId };
  const { error: deleteError, showError, clearError } = useAnnouncedError();
  const [deleting, setDeleting] = useState(false);
  // `deleting` disables the header only after a re-render; two presses in one tick would both get here.
  const inFlight = useRef(false);
  // Unlike a form, this page can be left during a delete: by the tab bar, a swipe or the browser's Back.
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      return () => {
        focused.current = false;
        clearError();
      };
    }, [clearError]),
  );

  // As the form's Delete goal: at once, with Undo, when the goal is at €0; otherwise the API refuses and the warning opens.
  async function remove(goal: SavingsGoalEntries) {
    if (inFlight.current) return;
    inFlight.current = true;
    setDeleting(true);
    clearError();
    try {
      await deleteGoal(ledger.ledgerId, goalId);
      offerGoalUndo(ledger.ledgerId, goal);
      if (focused.current) {
        // Still locked: the page is closing.
        router.dismissTo(savingsTab(month));
        return;
      }
    } catch (err) {
      const code = err instanceof ApiError ? err.code : null;
      if (code === 'not_found') reload();
      if (focused.current) {
        if (code === 'goal_not_empty') pushOnce({ pathname: '/delete-goal', params: link });
        else showError(goalRefusedText(code) ?? 'Couldn’t delete. Check your connection and try again.');
      }
    }
    inFlight.current = false;
    setDeleting(false);
  }

  return (
    <>
      <ScreenHeader
        back={{ label: 'Back', onPress: () => backOr(savingsTab(month)), disabled: deleting }}
        trailing={
          goal ? (
            <>
              <IconButton
                icon="plus"
                label={`Add money to ${goal.name}`}
                tone="accent"
                disabled={deleting}
                onPress={() => pushOnce({ pathname: '/savings-entry', params: link })}
              />
              <IconButton
                icon="edit"
                label="Edit goal"
                tone="muted"
                disabled={deleting}
                onPress={() => pushOnce({ pathname: '/goal-form', params: link })}
              />
              <IconButton
                icon="bin"
                label="Delete goal"
                tone="muted"
                disabled={deleting}
                onPress={() => remove(goal)}
              />
            </>
          ) : null
        }
      />
      {/* Above the scroll view, so it shows wherever the page is scrolled to. A goal that's gone says so below. */}
      {goal ? <ErrorLine text={deleteError} /> : null}
      <ScrollView
        // Ends 16pt above the tab bar, or above the Undo bar while it shows.
        style={[styles.scroll, { marginBottom: toast.offer ? toastRoom : barRoom }]}
        contentContainerStyle={styles.content}
      >
        <GoalLoad value={value} error={error} reload={reload}>
          {(goal) => (
            <>
              <View style={styles.titleRow}>
                <CategoryTile techName={goalTileKey(goalId)} label={goal.name} icon={goal.icon} size={52} />
                <Text variant="display" style={styles.name}>
                  {goal.name}
                </Text>
              </View>
              <BalanceCard goal={goal} />
              <Moves
                goal={goal}
                onOpenEntry={(entryId) => pushOnce({ pathname: '/savings-entry', params: { ...link, entryId } })}
                onOpenExpense={(expenseId) => pushOnce({ pathname: '/expense', params: { expenseId } })}
              />
            </>
          )}
        </GoalLoad>
      </ScrollView>
      {toast.offer ? <UndoToast offer={toast.offer} onUndo={toast.restore} /> : null}
    </>
  );
}

/** What the goal holds now, and the part of it from before the app: one screen-reader stop. */
function BalanceCard({ goal }: { goal: SavingsGoalEntries }) {
  const styles = useThemedStyles(makeStyles);
  const startingCents = toCents(goal.startingEur);
  const balanceCents = toCents(goal.balanceEur);
  return (
    <Card padding="padded" accessible style={styles.card}>
      <Text variant="labelRegular" color="muted">
        Balance
      </Text>
      <Text variant="amountLg" color={balanceCents < 0 ? 'danger' : 'text'}>
        {balanceText(balanceCents)}
      </Text>
      {startingCents > 0 && (
        <Text variant="labelRegular" color="muted" tabular>
          Starting amount {eur(startingCents)}
        </Text>
      )}
    </Card>
  );
}

/** The money added and the expenses paid from the goal, by day: newest first. */
function Moves({
  goal,
  onOpenEntry,
  onOpenExpense,
}: {
  goal: SavingsGoalEntries;
  onOpenEntry: (entryId: number) => void;
  onOpenExpense: (expenseId: number) => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const [today] = useState(() => kyivToday(new Date()));
  const days = movesByDay(goal);
  if (days.length === 0) {
    return (
      <Text variant="labelRegular" color="muted" style={styles.dayHead}>
        No money added yet.
      </Text>
    );
  }
  return (
    <View style={styles.days}>
      {days.map((day) => (
        <View key={day.date} style={styles.day}>
          {/* With its year, unlike a category's days: these run over all time. */}
          <Text variant="caption" color="muted" style={styles.dayHead}>
            {shortDate(day.date)}
          </Text>
          {day.expenses.map((expense) => {
            const name = expense.name || 'Expense';
            const cents = toCents(expense.amountEur);
            return (
              <MoveRow
                key={`expense-${expense.expenseId}`}
                title={name}
                caption={`${expense.categoryName} · ${uah(toCents(expense.amountUah))}`}
                amount={eur(-cents)}
                // The minus alone may not be read out.
                label={`${name}, ${expense.categoryName}, ${eur(cents)} used`}
                hint={expenseLocked(day.date, today) ? 'View this expense' : 'Edit this expense'}
                onPress={() => onOpenExpense(expense.expenseId)}
              />
            );
          })}
          {day.entries.map((entry) => (
            <MoveRow
              key={`entry-${entry.entryId}`}
              title={entry.note || 'Money added'}
              caption={uah(toCents(entry.amountUah))}
              amount={eur(toCents(entry.amountEur))}
              hint={expenseLocked(day.date, today) ? 'View this entry' : 'Edit this entry'}
              onPress={() => onOpenEntry(entry.entryId)}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

function MoveRow({
  title,
  caption,
  amount,
  label,
  hint,
  onPress,
}: {
  title: string;
  caption: string;
  amount: string;
  /** What a screen reader says, when the row's own texts aren't enough. */
  label?: string;
  hint: string;
  onPress: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const rowCard = useCardStyle('none');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      style={[rowCard, styles.item]}
    >
      <View style={styles.itemText}>
        <Text variant="bodyMedium">{title}</Text>
        <Text variant="caption" color="muted" tabular>
          {caption}
        </Text>
      </View>
      <Text variant="amount">{amount}</Text>
    </Pressable>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    page: { flex: 1, backgroundColor: colors.bg },
    screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: space.xl, paddingTop: space.xl },
    // Out to the screen's edges, with the gutter inside, so the scroll view doesn't clip the cards' side shadows.
    scroll: { marginHorizontal: -space.xl },
    // The 8pt under the last card keeps its shadow from being cut at the scroll view's edge.
    content: { gap: space.lg, paddingTop: space.sm, paddingBottom: space.sm, paddingHorizontal: space.xl },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
    // A long name wraps beside the tile.
    name: { flex: 1 },
    card: { gap: space.xxs },
    days: { gap: space.lg },
    day: { gap: space.sm },
    dayHead: { paddingHorizontal: space.xs },
    item: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: space.md,
      paddingVertical: space.sm,
      paddingHorizontal: space.md,
    },
    itemText: { gap: space.xxs, flex: 1 },
  });
