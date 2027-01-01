import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useAnnouncedError } from '@/announcedError';
import { ApiError } from '@/api/apiError';
import type { Currency, SavingsEntry, SavingsGoalEntries } from '@/api/types';
import { useColors, useThemedStyles } from '@/appearance/AppearanceContext';
import { useSession } from '@/auth/AuthContext';
import { backOr } from '@/closeToBudget';
import { AmountFields } from '@/components/AmountFields';
import { Button } from '@/components/Button';
import { DateChips } from '@/components/DateChips';
import { ErrorLine } from '@/components/ErrorLine';
import { GoalLoad } from '@/components/GoalLoad';
import { LoadError } from '@/components/LoadError';
import { ModalFormScreen, type Saving } from '@/components/ModalFormScreen';
import { Text } from '@/components/Text';
import { fieldStyle, TextField } from '@/components/TextField';
import { endedEntryText, ENTRY_GONE, entryRefusedText } from '@/data/entryForm';
import { expenseLocked, firstOpenDate } from '@/data/expenseLock';
import { restoreRefusedText } from '@/data/monthEnded';
import { deleteEntry, restoreEntry, saveEntry } from '@/data/savings';
import { setPendingUndo } from '@/data/undo';
import { useGoal } from '@/data/useGoal';
import { rateLabel, useRate } from '@/data/useRate';
import { eur, kyivToday, normalizeAmount, otherAmountText, toCents } from '@/format';
import { parseIdParam, parseMonthParam } from '@/linkParams';
import { savingsTab } from '@/savingsTab';
import { type Palette, space } from '@/theme';

/**
 * Adds money to a savings goal, `/savings-entry?goalId=4`, or edits what was added, `&entryId=12` (brief 139e). `month`
 * is only the Savings tab's month, to go back to when there's no page under the form.
 */
export default function SavingsEntryScreen() {
  const params = useLocalSearchParams<{
    goalId?: string | string[];
    entryId?: string | string[];
    month?: string | string[];
  }>();
  const goalId = parseIdParam(params.goalId);
  // Present but malformed (`&entryId=` included) is a bad link, not the add screen.
  const editing = params.entryId !== undefined;
  const entryId = parseIdParam(params.entryId);
  const month = parseMonthParam(params.month);
  const leave = () => backOr(savingsTab(month));
  // A save in flight navigates when it ends, so the user can't leave meanwhile.
  const [busy, setBusy] = useState(false);

  return (
    <ModalFormScreen title={editing ? 'Edit entry' : 'Add money'} onBack={leave} busy={busy}>
      {goalId === null || (editing && entryId === null) ? null : (
        <EntryLoader goalId={goalId} entryId={entryId} leave={leave} busy={busy} setBusy={setBusy} />
      )}
    </ModalFormScreen>
  );
}

/** Loads the goal, whose entries hold the one to edit; the API has no route for a single entry. */
function EntryLoader({
  goalId,
  entryId,
  ...form
}: { goalId: number; entryId: number | null; leave: () => void } & Saving) {
  const { ledger } = useSession();
  return (
    <GoalLoad {...useGoal(ledger.ledgerId, goalId)}>
      {(goal) => {
        const entry = goal.entries.find((candidate) => candidate.entryId === entryId) ?? null;
        if (entryId !== null && !entry) return <LoadError message={ENTRY_GONE} />;
        return <EntryForm key={entryId} goal={goal} entry={entry} {...form} />;
      }}
    </GoalLoad>
  );
}

/** An amount, a date and an optional note with one Save; `entry` is null when adding. */
function EntryForm({
  goal,
  entry,
  leave,
  busy,
  setBusy,
}: { goal: SavingsGoalEntries; entry: SavingsEntry | null; leave: () => void } & Saving) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { ledger } = useSession();
  // Kyiv dates, like the NBU rates they're priced at; read the clock once, when the form opens.
  const [today] = useState(() => kyivToday(new Date()));
  // An ended month's entry opens read-only, as an expense does, but can be deleted.
  const ended = !!entry && expenseLocked(entry.entryDate, today);

  const [date, setDate] = useState(entry?.entryDate ?? today);
  const [note, setNote] = useState(entry?.note ?? '');
  // Only the typed side is state; the other side is derived from it at the date's rate.
  const [entered, setEntered] = useState<Currency>(entry?.enteredCurrency ?? 'EUR');
  const [amountText, setAmountText] = useState(
    entry ? (entry.enteredCurrency === 'UAH' ? entry.amountUah : entry.amountEur) : '',
  );
  // While editing, the stored other-side amount, shown until the amount or the date changes.
  const [storedOther, setStoredOther] = useState<string | null>(
    entry ? (entry.enteredCurrency === 'UAH' ? entry.amountEur : entry.amountUah) : null,
  );
  const { error, showError, clearError } = useAnnouncedError();
  // The entry or its goal was deleted meanwhile: saving again can't help.
  const [gone, setGone] = useState(false);
  // `busy` disables the button only after a re-render; two presses in one tick would both get here.
  const inFlight = useRef(false);
  const locked = busy || gone || ended;

  const rate = useRate(date);
  const otherText = storedOther ?? otherAmountText(amountText, entered, rate.status === 'ok' ? rate.eurUah : null);

  /** Runs a save or a delete of an entry dated `day`, then leaves; a refusal or failure keeps the form open. */
  async function run(action: () => Promise<void>, day: string, failed: string) {
    inFlight.current = true;
    setBusy(true);
    clearError();
    try {
      await action();
      leave();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : null;
      setGone(code === 'not_found');
      showError(entryRefusedText(code, day.slice(0, 7), !entry) ?? failed);
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function save() {
    if (inFlight.current || locked) return;
    const amount = normalizeAmount(amountText);
    if (!amount) {
      showError('Enter an amount above 0, like 120 or 120.50.');
      return;
    }
    const input = { entryDate: date, note: note.trim(), amount, currency: entered };
    await run(
      () => saveEntry(ledger.ledgerId, goal.goalId, entry?.entryId ?? null, input),
      date,
      'Couldn’t save. Check your connection and try again.',
    );
  }

  // At once, with no question first, as for an expense: Undo covers a slip.
  async function remove({ entryId, entryDate, amountEur }: SavingsEntry) {
    if (inFlight.current || gone) return;
    await run(
      async () => {
        await deleteEntry(ledger.ledgerId, entryId);
        // The screen this returns to takes the offer: the goal's page, or the Savings tab when opened from a link.
        setPendingUndo({
          message: `Deleted ${eur(toCents(amountEur))} from “${goal.name}”`,
          restore: () => restoreEntry(ledger.ledgerId, entryId),
          refusedText: (err) => (err instanceof ApiError ? restoreRefusedText(err.code, entryDate.slice(0, 7)) : null),
        });
      },
      entryDate,
      'Couldn’t delete. Check your connection and try again.',
    );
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
      {entry && ended ? <Text variant="bodyMedium">{endedEntryText(entry.entryDate.slice(0, 7))}</Text> : null}

      <View style={styles.group}>
        <AmountFields
          entered={entered}
          amountText={amountText}
          otherText={otherText}
          onChange={(currency, typed) => {
            setEntered(currency);
            setStoredOther(null);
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
            setStoredOther(null);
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

      {gone ? null : (
        <>
          {ended ? null : <Button variant="primary" label="Save" busy={busy} onPress={save} />}
          {entry ? (
            <Button variant="dangerText" label="Delete entry" disabled={busy} onPress={() => remove(entry)} />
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
