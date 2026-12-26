import { useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, View } from 'react-native';
import type { SavingsMonth } from '@/api/types';
import { useColors, useThemedStyles } from '@/appearance/AppearanceContext';
import { BottomSheet } from '@/components/BottomSheet';
import { CategoryTile } from '@/components/CategoryTile';
import { Icon } from '@/components/Icon';
import { Pressable } from '@/components/Pressable';
import { Text } from '@/components/Text';
import { fieldStyle } from '@/components/TextField';
import { balanceText, type GoalChoice, goalChoices, goalTileKey } from '@/data/savingsFigures';
import { toCents } from '@/format';
import { type Palette, size, space } from '@/theme';

/** Rows shown before the sheet's list scrolls; the half row shows that there are more. */
const VISIBLE_ROWS = 6.5;
const ROW_HEIGHT = size.control;

/** What a goal's row says beside its name: what it holds, or that it was deleted. */
function detailOf({ goal, deleted }: GoalChoice): { text: string; short: boolean } {
  const cents = toCents(goal.balanceEur);
  return deleted ? { text: 'Deleted', short: false } : { text: balanceText(cents), short: cents < 0 };
}

/**
 * The expense form's "From savings" (brief 139g): the goal that pays, or None. It opens a sheet with the goals and what
 * each holds. Nothing in a ledger without goals.
 */
export function GoalField({
  savings,
  value,
  storedId,
  onChange,
  disabled,
}: {
  savings: SavingsMonth;
  value: number | null;
  /** The goal the saved expense names, offered even when it was deleted since. */
  storedId: number | null;
  onChange: (goalId: number | null) => void;
  /** The choice shows, but can't change (an ended month's expense). */
  disabled: boolean;
}) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const [open, setOpen] = useState(false);
  const choices = goalChoices(savings, storedId);
  if (choices.length === 0 && value === null) return null;

  const chosen = choices.find(({ goal }) => goal.goalId === value);
  // A goal picked here and deleted meanwhile is in neither list.
  const name = value === null ? 'None' : (chosen?.goal.name ?? 'Deleted goal');
  // Read-only, a balance would be that month's, not today's.
  const detail = chosen && (chosen.deleted || !disabled) ? detailOf(chosen) : null;

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`From savings: ${name}${detail ? `, ${detail.text}` : ''}`}
        disabled={disabled}
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
        style={styles.field}
      >
        <Text variant="label" color="muted" style={styles.label}>
          From savings
        </Text>
        <Text variant="body" numberOfLines={1} style={styles.shrink}>
          {name}
        </Text>
        {detail ? (
          <Text variant="body" color={detail.short ? 'danger' : 'muted'} tabular style={styles.whole}>
            {detail.text}
          </Text>
        ) : null}
        {disabled ? null : (
          <View style={styles.whole}>
            <Icon name="down" color={colors.muted} />
          </View>
        )}
      </Pressable>
      <BottomSheet visible={open} title="From savings" closeLabel="Close goal list" onClose={() => setOpen(false)}>
        <ScrollView accessibilityRole="radiogroup" accessibilityLabel="From savings" style={styles.list}>
          {[null, ...choices].map((choice) => {
            const goalId = choice?.goal.goalId ?? null;
            const rowName = choice?.goal.name ?? 'None';
            const rowDetail = choice && detailOf(choice);
            return (
              <Pressable
                key={goalId}
                accessibilityRole="radio"
                accessibilityLabel={rowDetail ? `${rowName}, ${rowDetail.text}` : rowName}
                aria-checked={goalId === value}
                onPress={() => {
                  setOpen(false);
                  onChange(goalId);
                }}
                style={styles.option}
              >
                {choice ? (
                  <CategoryTile
                    techName={goalTileKey(choice.goal.goalId)}
                    label={rowName}
                    icon={choice.goal.icon}
                    size={28}
                  />
                ) : null}
                <Text variant="bodyMedium" numberOfLines={1} style={styles.name}>
                  {rowName}
                </Text>
                {rowDetail ? (
                  <Text variant="amount" color={rowDetail.short ? 'danger' : 'muted'}>
                    {rowDetail.text}
                  </Text>
                ) : null}
                {/* Its room is kept on every row, so the balances line up. */}
                <View style={styles.check}>
                  {goalId === value ? <Icon name="check" size={18} color={colors.accent} /> : null}
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      </BottomSheet>
    </>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    field: { ...fieldStyle(colors), flexDirection: 'row', alignItems: 'center', gap: space.sm },
    // Pushes the choice to the row's end.
    label: { flexGrow: 1, flexShrink: 0 },
    // A long name gives way to the rest, which on web would wrap or shrink otherwise.
    shrink: { flexShrink: 1 },
    whole: { flexShrink: 0 },
    list: { maxHeight: VISIBLE_ROWS * ROW_HEIGHT },
    option: {
      minHeight: ROW_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.md,
    },
    name: { flex: 1 },
    check: { width: space.xl },
  });
