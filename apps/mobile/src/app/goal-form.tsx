import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, type TextInputInstance, View } from 'react-native';
import { useAnnouncedError } from '@/announcedError';
import { ApiError } from '@/api/apiError';
import type { SavingsGoal } from '@/api/types';
import { useColors, useThemedStyles } from '@/appearance/AppearanceContext';
import { useSession } from '@/auth/AuthContext';
import { backOr } from '@/closeToBudget';
import { AmountField } from '@/components/AmountFields';
import { Button } from '@/components/Button';
import { CategoryIconField } from '@/components/CategoryIconPicker';
import { ErrorLine } from '@/components/ErrorLine';
import { LoadError } from '@/components/LoadError';
import { LoadState } from '@/components/LoadState';
import { ModalFormScreen, type Saving } from '@/components/ModalFormScreen';
import { Text } from '@/components/Text';
import { fieldStyle, TextField } from '@/components/TextField';
import { changedGoalFields, checkGoal, GOAL_GONE, goalRefusedText } from '@/data/goalForm';
import { addGoal, deleteGoal, editGoal } from '@/data/savings';
import { useSavings } from '@/data/useSavings';
import { kyivMonth } from '@/format';
import { parseIdParam } from '@/linkParams';
import { type Palette, space } from '@/theme';

/** Closes the modal; opened straight from a web link, it goes to the Savings tab. */
const leave = () => backOr('/savings');

/** Adds a savings goal, `/goal-form`, or edits one, `/goal-form?goalId=4` (brief 139d). */
export default function GoalFormScreen() {
  const params = useLocalSearchParams<{ goalId?: string | string[] }>();
  // Present but malformed (`?goalId=` included) is a bad link, not the add screen.
  const editing = params.goalId !== undefined;
  const goalId = parseIdParam(params.goalId);
  // A save in flight navigates when it ends, so the user can't leave meanwhile.
  const [busy, setBusy] = useState(false);

  return (
    <ModalFormScreen title={editing ? 'Edit goal' : 'Add a goal'} onBack={leave} busy={busy}>
      {goalId !== null ? (
        <EditLoader goalId={goalId} busy={busy} setBusy={setBusy} />
      ) : editing ? null : (
        <GoalForm current={null} busy={busy} setBusy={setBusy} />
      )}
    </ModalFormScreen>
  );
}

/** Finds the goal in the ledger's list, which every month has in full, and opens the form on it. */
function EditLoader({ goalId, busy, setBusy }: { goalId: number } & Saving) {
  const styles = useThemedStyles(makeStyles);
  const { ledger } = useSession();
  const [month] = useState(() => kyivMonth(new Date()));
  const { goals, error, reload } = useSavings(ledger.ledgerId, month);
  const goal = goals?.find((candidate) => candidate.goalId === goalId);
  if (goal) return <GoalForm key={goalId} current={goal} busy={busy} setBusy={setBusy} />;
  return (
    <View style={styles.body}>
      <LoadState
        data={goals}
        error={error}
        onRetry={reload}
        loadMessage="Couldn’t load this goal. Check your connection and try again."
        spinnerStyle={null}
      >
        {() => <LoadError message={GOAL_GONE} />}
      </LoadState>
    </View>
  );
}

/** A goal's name, starting amount and icon with one Save; `current` is null when adding. */
function GoalForm({ current, busy, setBusy }: { current: SavingsGoal | null } & Saving) {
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
  async function run(action: () => Promise<void>, failed: string) {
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
      showError(goalRefusedText(code) ?? failed);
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

  // At once, with no confirm and no Undo: a goal that can be deleted holds no money.
  async function remove(goalId: number) {
    if (inFlight.current || gone) return;
    await run(() => deleteGoal(ledger.ledgerId, goalId), 'Couldn’t delete. Check your connection and try again.');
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
            <Button variant="dangerText" label="Delete goal" disabled={busy} onPress={() => remove(current.goalId)} />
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
