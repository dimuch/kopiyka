import { StyleSheet, View } from 'react-native';
import { FigureRow } from '@/components/FigureRow';
import type { spendingFigures } from '@/data/monthSummary';
import { space } from '@/theme';

/**
 * Spent, Budgeted and Remaining across a card, read as one by a screen reader. `pendingLabel` is what it says while
 * `figures` is null (the values show as '—').
 */
export function SpendingFigures({
  figures,
  pendingLabel,
}: {
  figures: ReturnType<typeof spendingFigures> | null;
  pendingLabel?: string;
}) {
  return (
    <View accessible accessibilityLabel={figures?.label ?? pendingLabel} style={styles.figures}>
      <FigureRow
        figures={[
          { label: 'Spent', value: figures?.spent },
          { label: 'Budgeted', value: figures?.budgeted },
          { label: 'Remaining', value: figures?.remaining, over: figures?.over },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // Spread across the card's full width, as on Budget: Spent at the left, Budgeted centred, Remaining at the right.
  figures: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
});
