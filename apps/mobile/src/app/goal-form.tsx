import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useAnnouncedError } from '@/announcedError';
import { useColors, useThemedStyles } from '@/appearance/AppearanceContext';
import { useSession } from '@/auth/AuthContext';
import { backOr } from '@/closeToBudget';
import { AmountField } from '@/components/AmountFields';
import { Button } from '@/components/Button';
import { CategoryIconField } from '@/components/CategoryIconPicker';
import { ErrorLine } from '@/components/ErrorLine';
import { ModalFormScreen, type Saving } from '@/components/ModalFormScreen';
import { Text } from '@/components/Text';
import { fieldStyle, TextField } from '@/components/TextField';
import { checkGoal } from '@/data/goalForm';
import { addGoal } from '@/data/savings';
import { type Palette, space } from '@/theme';

/** Closes the modal; opened straight from a web link, it goes to the Savings tab. */
const leave = () => backOr('/savings');

/** Adds a savings goal, `/goal-form` (brief 139d). */
export default function GoalFormScreen() {
  // A save in flight navigates when it ends, so the user can't leave meanwhile.
  const [busy, setBusy] = useState(false);

  return (
    <ModalFormScreen title="Add a goal" onBack={leave} busy={busy}>
      <GoalForm busy={busy} setBusy={setBusy} />
    </ModalFormScreen>
  );
}

/** A goal's name, starting amount and icon with one Save. */
function GoalForm({ busy, setBusy }: Saving) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { ledger } = useSession();
  const [nameText, setNameText] = useState('');
  const [startingText, setStartingText] = useState('');
  const [icon, setIcon] = useState<string | null>(null);
  const { error, showError, clearError } = useAnnouncedError();
  // `busy` disables the button only after a re-render; two presses in one tick would both get here.
  const inFlight = useRef(false);

  async function save() {
    if (inFlight.current) return;
    const checked = checkGoal(nameText, startingText, false);
    if ('error' in checked) {
      showError(checked.error);
      return;
    }
    inFlight.current = true;
    setBusy(true);
    clearError();
    try {
      await addGoal(ledger.ledgerId, { ...checked, icon });
      leave();
    } catch {
      showError('Couldn’t save. Check your connection and try again.');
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
          onSubmitEditing={save}
          editable={!busy}
          autoFocus
          placeholder="e.g. Vacation"
          placeholderTextColor={colors.muted}
          style={styles.input}
        />
      </View>

      <View style={styles.group}>
        <AmountField
          label="Starting amount"
          currency="EUR"
          value={startingText}
          onChangeText={(typed) => {
            setStartingText(typed);
            clearError();
          }}
          onSubmitEditing={save}
          editable={!busy}
        />
        <Text variant="labelRegular" color="muted">
          What you’d saved before adding the goal here. It counts in every month.
        </Text>
      </View>

      <CategoryIconField
        value={icon}
        disabled={busy}
        onChange={(picked) => {
          setIcon(picked);
          clearError();
        }}
      />

      <ErrorLine text={error} />

      <Button variant="primary" label="Save" busy={busy} onPress={save} />
    </ScrollView>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    body: { gap: space.lg, paddingTop: space.lg, paddingBottom: space.huge },
    group: { gap: space.sm },
    input: fieldStyle(colors),
  });
