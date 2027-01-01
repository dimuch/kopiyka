import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, type TextInputInstance, View } from 'react-native';
import { useAnnouncedError } from '@/announcedError';
import { ApiError } from '@/api/apiError';
import type { SavingsGoalEntries } from '@/api/types';
import { useColors, useThemedStyles } from '@/appearance/AppearanceContext';
import { useSession } from '@/auth/AuthContext';
import { backOr } from '@/closeToBudget';
import { AmountField } from '@/components/AmountFields';
import { Button } from '@/components/Button';
import { CategoryIconField } from '@/components/CategoryIconPicker';
import { ErrorLine } from '@/components/ErrorLine';
import { GoalLoad } from '@/components/GoalLoad';
import { ModalFormScreen, type Saving } from '@/components/ModalFormScreen';
import { Text } from '@/components/Text';
import { fieldStyle, TextField } from '@/components/TextField';
import { changedGoalFields, checkGoal, goalRefusedText } from '@/data/goalForm';
import { offerGoalUndo } from '@/data/goalUndo';
import { addGoal, deleteGoal, editGoal } from '@/data/savings';
import { useGoal } from '@/data/useGoal';
import { parseIdParam, parseMonthParam } from '@/linkParams';
import { usePushOnce } from '@/pushOnce';
import { savingsTab } from '@/savingsTab';
import { type Palette, space } from '@/theme';

/**
 * Adds a savings goal, `/goal-form`, or edits one, `/goal-form?goalId=4` (brief 139d). `month` is only the Savings tab's
 * month, to go back to.
 */
export default function GoalFormScreen() {
  const params = useLocalSearchParams<{ goalId?: string | string[]; month?: string | string[] }>();
  // Present but malformed (`?goalId=` included) is a bad link, not the add screen.
  const editing = params.goalId !== undefined;
  const goalId = parseIdParam(params.goalId);
  const month = parseMonthParam(params.month);
  // A save in flight navigates when it ends, so the user can't leave meanwhile.
  const [busy, setBusy] = useState(false);

  return (
    <ModalFormScreen title={editing ? 'Edit goal' : 'Add a goal'} onBack={() => backOr(savingsTab(month))} busy={busy}>
      {goalId !== null ? (
        <EditLoader goalId={goalId} month={month} busy={busy} setBusy={setBusy} />
      ) : editing ? null : (
        <GoalForm current={null} month={month} busy={busy} setBusy={setBusy} />
      )}
    </ModalFormScreen>
  );
}

/** Loads the goal and opens the form on it. */
function EditLoader({ goalId, ...form }: { goalId: number; month: string | null } & Saving) {
  const { ledger } = useSession();
  return (
    <GoalLoad {...useGoal(ledger.ledgerId, goalId)}>
      {(goal) => <GoalForm key={goalId} current={goal} {...form} />}
    </GoalLoad>
  );
}

/** A goal's name, starting amount and icon with one Save; `current` is null when adding. */
function GoalForm({
  current,
  month,
  busy,
  setBusy,
}: { current: SavingsGoalEntries | null; month: string | null } & Saving) {
  const tab = savingsTab(month);
  const pushOnce = usePushOnce();
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { ledger } = useSession();
  const [nameText, setNameText] = useState(current?.name ?? '');
  const [startingText, setStartingText] = useState(current?.startingEur ?? '');
  const [icon, setIcon] = useState(current?.icon ?? null);
  const { error, showError, clearError } = useAnnouncedError();
  // The goal was deleted meanwhile: saving again can't help.
  const [gone, setGone] = useState(false);
  // `busy` disables the button only after a re-render; two presses in one tick would both get here.
  const inFlight = useRef(false);
  const startingInput = useRef<TextInputInstance>(null);
  const locked = busy || gone;

  /** Runs a save or a delete, then leaves; a refusal or failure keeps the form open with its reason. */
  async function run(action: () => Promise<void>, failed: string, leave = () => backOr(tab)) {
    inFlight.current = true;
    setBusy(true);
    clearError();
    try {
      await action();
      leave();
    } catch (err) {
      // Adding names no goal: a not_found there is an API older than the app, so nothing is gone.
      const code = err instanceof ApiError && current ? err.code : null;
      setGone(code === 'not_found');
      // Only a delete is refused so: the goal has money in it, or is short of it, and the next screen asks first.
      if (current && code === 'goal_not_empty')
        pushOnce({ pathname: '/delete-goal', params: { goalId: current.goalId, ...(month && { month }) } });
      else showError(goalRefusedText(code) ?? failed);
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function save() {
    if (inFlight.current || gone) return;
    const checked = checkGoal(nameText, startingText, current !== null);
    if ('error' in checked) {
      showError(checked.error);
      return;
    }
    const fields = { ...checked, icon };
    await run(async () => {
      if (!current) return addGoal(ledger.ledgerId, fields);
      const changes = changedGoalFields(fields, current);
      if (Object.keys(changes).length) await editGoal(ledger.ledgerId, current.goalId, changes);
    }, 'Couldn’t save. Check your connection and try again.');
  }

  // At once, with Undo, when the goal is at €0. Otherwise the API refuses, and `run` opens the warning.
  async function remove(goal: SavingsGoalEntries) {
    if (inFlight.current || gone) return;
    await run(
      async () => {
        await deleteGoal(ledger.ledgerId, goal.goalId);
        offerGoalUndo(ledger.ledgerId, goal);
      },
      'Couldn’t delete. Check your connection and try again.',
      // Past the goal's page, which has nothing left to show.
      () => router.dismissTo(tab),
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.body}
      keyboardShouldPersistTaps="handled"
      // The number keyboard has no Return key, so Save has to stay reachable above it.
      automaticallyAdjustKeyboardInsets
    >
      <View style={styles.group}>
        <Text variant="label" color="muted">
          Name
        </Text>
        <TextField
          accessibilityLabel="Goal name"
          value={nameText}
          onChangeText={(typed) => {
            setNameText(typed);
            clearError();
          }}
          // Not a save: a blank starting amount would go through as €0.
          onSubmitEditing={() => startingInput.current?.focus()}
          returnKeyType="next"
          submitBehavior="submit"
          editable={!locked}
          autoFocus
          placeholder="e.g. Vacation"
          placeholderTextColor={colors.muted}
          style={styles.input}
        />
      </View>

      <View style={styles.group}>
        <AmountField
          ref={startingInput}
          label="Starting amount"
          currency="EUR"
          value={startingText}
          onChangeText={(typed) => {
            setStartingText(typed);
            clearError();
          }}
          onSubmitEditing={save}
          editable={!locked}
        />
        <Text variant="labelRegular" color="muted">
          What you’d saved before adding the goal here. It counts in every month.
        </Text>
      </View>

      <CategoryIconField
        value={icon}
        disabled={locked}
        onChange={(picked) => {
          setIcon(picked);
          clearError();
        }}
      />

      <ErrorLine text={error} />

      {gone ? null : (
        <>
          <Button variant="primary" label="Save" busy={busy} onPress={save} />
          {current ? (
            <Button variant="dangerText" label="Delete goal" disabled={busy} onPress={() => remove(current)} />
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    body: { gap: space.lg, paddingTop: space.lg, paddingBottom: space.huge },
    group: { gap: space.sm },
    input: fieldStyle(colors),
  });
