import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useAnnouncedError } from '@/announcedError';
import { ApiError } from '@/api/apiError';
import type { SavingsGoalEntries } from '@/api/types';
import { useSession } from '@/auth/AuthContext';
import { backOr } from '@/closeToBudget';
import { Button } from '@/components/Button';
import { ErrorLine } from '@/components/ErrorLine';
import { GoalLoad } from '@/components/GoalLoad';
import { ModalFormScreen, type Saving } from '@/components/ModalFormScreen';
import { Text } from '@/components/Text';
import { deleteGoalWarning, goalRefusedText } from '@/data/goalForm';
import { NOTHING_TO_UNDO } from '@/data/monthEnded';
import { deleteGoal, restoreGoal } from '@/data/savings';
import { setPendingUndo } from '@/data/undo';
import { useGoal } from '@/data/useGoal';
import { parseIdParam, parseMonthParam } from '@/linkParams';
import { savingsTab } from '@/savingsTab';
import { space } from '@/theme';

/**
 * Warns before deleting a savings goal that still has money, `/delete-goal?goalId=4` (brief 145). `month` is only the
 * Savings tab's month, to go back to.
 */
export default function DeleteGoalScreen() {
  const params = useLocalSearchParams<{ goalId?: string | string[]; month?: string | string[] }>();
  const goalId = parseIdParam(params.goalId);
  const month = parseMonthParam(params.month);
  // A delete in flight navigates when it ends, so the user can't leave meanwhile.
  const [busy, setBusy] = useState(false);

  return (
    <ModalFormScreen title="Delete goal" onBack={() => backOr(savingsTab(month))} busy={busy}>
      {goalId !== null ? <ConfirmLoader goalId={goalId} month={month} busy={busy} setBusy={setBusy} /> : null}
    </ModalFormScreen>
  );
}

function ConfirmLoader({ goalId, ...confirm }: { goalId: number; month: string | null } & Saving) {
  const { ledger } = useSession();
  return <GoalLoad {...useGoal(ledger.ledgerId, goalId)}>{(goal) => <Confirm goal={goal} {...confirm} />}</GoalLoad>;
}

function Confirm({ goal, month, busy, setBusy }: { goal: SavingsGoalEntries; month: string | null } & Saving) {
  const { ledger } = useSession();
  const warning = deleteGoalWarning(goal);
  const { error, showError, clearError } = useAnnouncedError();
  // The goal was deleted meanwhile: pressing again can't help.
  const [gone, setGone] = useState(false);
  // `busy` disables the button only after a re-render; two presses in one tick would both get here.
  const inFlight = useRef(false);

  async function remove() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    clearError();
    try {
      await deleteGoal(ledger.ledgerId, goal.goalId, true);
      // The Savings tab takes the offer when it gains focus.
      setPendingUndo({
        message: `Deleted “${goal.name}”`,
        restore: () => restoreGoal(ledger.ledgerId, goal.goalId),
        refusedText: (err) => (err instanceof ApiError && err.code === 'not_found' ? NOTHING_TO_UNDO : null),
      });
      // Past the goal's form and page, which have nothing left to show.
      router.dismissTo(savingsTab(month));
    } catch (err) {
      const code = err instanceof ApiError ? err.code : null;
      setGone(code === 'not_found');
      showError(goalRefusedText(code) ?? 'Couldn’t delete. Check your connection and try again.');
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <Text accessibilityRole="header" variant="title">
        {warning.title}
      </Text>
      <Text variant="body">{warning.body}</Text>

      <ErrorLine text={error} />

      {gone ? null : <Button variant="danger" label="Delete goal" busy={busy} onPress={remove} />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.lg, paddingTop: space.lg, paddingBottom: space.huge },
});
