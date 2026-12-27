import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useCardStyle } from '@/components/Card';
import { CategoryTile } from '@/components/CategoryTile';
import { Pressable } from '@/components/Pressable';
import type { DragHandlers } from '@/components/ReorderList';
import { Text } from '@/components/Text';
import { space } from '@/theme';

/**
 * A card with a tile, a name and an amount: a category or an expense on the Expenses tab, a goal on the Savings tab
 * (brief 139d).
 * Without `onPress` it's only read: a goal deleted since has no page to open.
 */
export function TileRow({
  tileKey,
  tileLabel,
  name,
  icon,
  amount,
  amountNote,
  amountColor,
  label,
  onPress,
  drag,
  action,
  children,
}: {
  /** Picks the tile's colour: a category's tech name, or `goalTileKey`. */
  tileKey: string;
  /** Its first letter shows in a tile without an icon: `name`, unless the tile stands for something else. */
  tileLabel?: string;
  name: string;
  icon: string | null;
  amount: string;
  /** Muted, after the amount: 'of €120'. */
  amountNote?: string;
  /** For an amount that needs a warning; the row's text says the same in words. */
  amountColor?: 'danger';
  /** What a screen reader says for the whole row, its amounts included. */
  label: string;
  onPress?: () => void;
  /** From ReorderList, for a row that can be dragged. */
  drag?: DragHandlers;
  /** A button at the row's end, such as "+". */
  action?: ReactNode;
  /** Under the name and amount: a bar, a note. */
  children?: ReactNode;
}) {
  const rowCard = useCardStyle('none');
  const content = (
    <>
      <CategoryTile techName={tileKey} label={tileLabel ?? name} icon={icon} />
      <View style={styles.body}>
        <View style={styles.top}>
          <Text variant="bodyMedium" numberOfLines={1} style={styles.name}>
            {name}
          </Text>
          <Text variant="amount" color={amountColor} style={styles.amount}>
            {amount}
            {amountNote ? <Text variant="body" color="muted">{` ${amountNote}`}</Text> : null}
          </Text>
        </View>
        {children}
      </View>
    </>
  );
  return (
    // Two sibling buttons, not one inside the other: VoiceOver couldn't reach a nested one, and web would nest
    // role="button" (as on Budget). Only the row drags.
    <View style={[rowCard, styles.card, action ? styles.withAction : null]}>
      {onPress ? (
        <Pressable {...drag} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.row}>
          {content}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={label} style={styles.row}>
          {content}
        </View>
      )}
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center' },
  // The button sits this far from the card's edge, like Budget's edit button.
  withAction: { paddingRight: space.sm },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    paddingHorizontal: space.md,
  },
  body: { flex: 1, gap: space.sm },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space.sm },
  name: { flexShrink: 1 },
  // The name gives way to the amount, which stays on one line.
  amount: { flexShrink: 0 },
});
