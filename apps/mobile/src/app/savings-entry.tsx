import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useAnnouncedError } from '@/announcedError';
import { ApiError } from '@/api/apiError';
import type { Currency, SavingsGoalEntries } from '@/api/types';
import { useColors, useThemedStyles } from '@/appearance/AppearanceContext';
import { useSession } from '@/auth/AuthContext';
import { backOr } from '@/closeToBudget';
import { AmountFields } from '@/components/AmountFields';
import { Button } from '@/components/Button';
import { DateChips } from '@/components/DateChips';
import { ErrorLine } from '@/components/ErrorLine';
import { GoalLoad } from '@/components/GoalLoad';
import { ModalFormScreen, type Saving } from '@/components/ModalFormScreen';
import { Text } from '@/components/Text';
import { fieldStyle, TextField } from '@/components/TextField';
import { entryRefusedText } from '@/data/entryForm';
import { firstOpenDate } from '@/data/expenseLock';
import { saveEntry } from '@/data/savings';
import { useGoal } from '@/data/useGoal';
import { rateLabel, useRate } from '@/data/useRate';
import { kyivToday, normalizeAmount, otherAmountText } from '@/format';
import { parseIdParam, parseMonthParam } from '@/linkParams';
import { savingsTab } from '@/savingsTab';
import { type Palette, space } from '@/theme';

/**
 * Adds money to a savings goal, `/savings-entry?goalId=4` (brief 139e). `month` is only the Savings tab's month, to go
 * back to when there's no page under the form.
 */
export default function SavingsEntryScreen() {
  const params = useLocalSearchParams<{ goalId?: string | string[]; month?: string | string[] }>();
  const goalId = parseIdParam(params.goalId);
  const month = parseMonthParam(params.month);
  const leave = () => backOr(savingsTab(month));
  // A save in flight navigates when it ends, so the user can't leave meanwhile.
  const [busy, setBusy] = useState(false);

  return (
    <ModalFormScreen title="Add money" onBack={leave} busy={busy}>
      {goalId === null ? null : <EntryLoader goalId={goalId} leave={leave} busy={busy} setBusy={setBusy} />}
    </ModalFormScreen>
  );
}

/** Loads the goal and opens the form on it. */
function EntryLoader({ goalId, ...form }: { goalId: number; leave: () => void } & Saving) {
  const { ledger } = useSession();
  return <GoalLoad {...useGoal(ledger.ledgerId, goalId)}>{(goal) => <EntryForm goal={goal} {...form} />}</GoalLoad>;
}

/** An amount, a date and an optional note with one Save. */
function EntryForm({ goal, leave, busy, setBusy }: { goal: SavingsGoalEntries; leave: () => void } & Saving) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { ledger } = useSession();
  // Kyiv dates, like the NBU rates they're priced at; read the clock once, when the form opens.
  const [today] = useState(() => kyivToday(new Date()));

  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  // Only the typed side is state; the other side is derived from it at the date's rate.
  const [entered, setEntered] = useState<Currency>('EUR');
  const [amountText, setAmountText] = useState('');
  const { error, showError, clearError } = useAnnouncedError();
  // The goal was deleted meanwhile: saving again can't help.
  const [gone, setGone] = useState(false);
  // `busy` disables the button only after a re-render; two presses in one tick would both get here.
  const inFlight = useRef(false);
  const locked = busy || gone;

  const rate = useRate(date);
  const otherText = otherAmountText(amountText, entered, rate.status === 'ok' ? rate.eurUah : null);

  async function save() {
    if (inFlight.current || locked) return;
    const amount = normalizeAmount(amountText);
    if (!amount) {
      showError('Enter an amount above 0, like 120 or 120.50.');
      return;
    }
    inFlight.current = true;
    setBusy(true);
    clearError();
    try {
      const input = { entryDate: date, note: note.trim(), amount, currency: entered };
      await saveEntry(ledger.ledgerId, goal.goalId, input);
      leave();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : null;
      setGone(code === 'not_found');
      showError(
        entryRefusedText(code, date.slice(0, 7), true) ?? 'Couldn’t save. Check your connection and try again.',
      );
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <ScrollView
      contentContainerStyle={styles.body}
      keyboardShouldPersistTaps="handled"
      // The number keyboard has no Return key, so Save has to stay reachable above it.
      automaticallyAdjustKeyboardInsets
    >
      <Text variant="labelRegular" color="muted">
        For {goal.name}
      </Text>

      <View style={styles.group}>
        <AmountFields
          entered={entered}
          amountText={amountText}
          otherText={otherText}
          onChange={(currency, typed) => {
            setEntered(currency);
            setAmountText(typed);
            clearError();
          }}
          disabled={locked}
        />
        <Text variant="caption" color="muted" tabular>
          {rateLabel(rate, date)}
        </Text>
      </View>

      <View style={styles.group}>
        <Text variant="label" color="muted">
          Date
        </Text>
        <DateChips
          value={date}
          today={today}
          min={firstOpenDate(today)}
          onChange={(picked) => {
            setDate(picked);
            clearError();
          }}
          disabled={locked}
        />
      </View>

      <View style={styles.group}>
        <Text variant="label" color="muted">
          Note (optional)
        </Text>
        <TextField
          accessibilityLabel="Note, optional"
          value={note}
          onChangeText={(typed) => {
            setNote(typed);
            clearError();
          }}
          onSubmitEditing={save}
          editable={!locked}
          placeholder="e.g. Bonus"
          placeholderTextColor={colors.muted}
          maxLength={200}
          style={styles.input}
        />
      </View>

      <ErrorLine text={error} />

      {gone ? null : <Button variant="primary" label="Save" busy={busy} onPress={save} />}
    </ScrollView>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    body: { gap: space.lg, paddingTop: space.lg, paddingBottom: space.huge },
    group: { gap: space.sm },
    input: fieldStyle(colors),
  });
