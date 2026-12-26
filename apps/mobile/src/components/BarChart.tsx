import { StyleSheet, View } from 'react-native';
import { useAppearance, useThemedStyles } from '@/appearance/AppearanceContext';
import { Card } from '@/components/Card';
import { Text } from '@/components/Text';
import { categoryTile, type Palette, radius, space } from '@/theme';

export interface ChartBar {
  id: number;
  name: string;
  /** Muted, under the name: 'Deleted'. */
  note?: string;
  amount: string;
  /** 0–1 of the track; 1 for the largest. */
  fill: number;
  /** Picks the bar's colour, the one its tile's icon has: a category's tech name, or `goalTileKey`. */
  tileKey: string;
  /** What a screen reader says for the whole bar, its amount included. */
  label: string;
}

/** Statistics' chart: a card of bars, each measured against the largest (briefs 134, 139i). */
export function BarChart({ title, bars }: { title: string; bars: ChartBar[] }) {
  const styles = useThemedStyles(makeStyles);
  const { scheme } = useAppearance();
  return (
    <Card padding="padded" style={styles.chart}>
      <Text variant="heading" accessibilityRole="header">
        {title}
      </Text>
      {bars.map((bar) => (
        <View key={bar.id} accessible accessibilityLabel={bar.label} style={styles.bar}>
          <View style={styles.barLabel}>
            <Text variant="bodyMedium" numberOfLines={1} style={styles.barName}>
              {bar.name}
            </Text>
            <Text variant="amount">{bar.amount}</Text>
          </View>
          {bar.note && (
            <Text variant="caption" color="muted">
              {bar.note}
            </Text>
          )}
          <View style={styles.barTrack}>
            <View
              style={[
                styles.barFill,
                { width: `${bar.fill * 100}%`, backgroundColor: categoryTile(bar.tileKey, scheme).fg },
              ]}
            />
          </View>
        </View>
      ))}
    </Card>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    chart: { gap: space.md },
    bar: { gap: space.xs },
    barLabel: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
    barName: { flex: 1 },
    // ProgressBar's track, twice as tall: here the bar is the figure, not a hint under it.
    barTrack: { height: 8, backgroundColor: colors.track, borderRadius: radius.pill },
    // At least a dot wide, so a small share still shows.
    barFill: { height: 8, minWidth: 8, borderRadius: radius.pill },
  });
