import { StyleSheet, View } from 'react-native';
import { useThemedStyles } from '@/appearance/AppearanceContext';
import { BottomSheet } from '@/components/BottomSheet';
import { Pressable } from '@/components/Pressable';
import { Text } from '@/components/Text';
import { monthLabel, monthWeeks, shortDate } from '@/format';
import { type Palette, radius, size, space } from '@/theme';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

interface Props {
  visible: boolean;
  /** Dates are 'YYYY-MM-DD'. */
  value: string;
  /** The earliest pickable date. */
  min: string;
  /** The latest pickable date; its month is the one shown. */
  today: string;
  onPick: (date: string) => void;
  onClose: () => void;
}

/** This month's days in a bottom sheet, weeks from Monday. Only days from `min` to `today` can be picked. */
export function CalendarSheet({ visible, value, min, today, onPick, onClose }: Props) {
  const styles = useThemedStyles(makeStyles);
  const month = today.slice(0, 7);
  return (
    <BottomSheet visible={visible} title={monthLabel(month)} closeLabel="Close calendar" onClose={onClose}>
      <View style={styles.grid}>
        {/* Hidden from screen readers: each day's name says its weekday. */}
        <View aria-hidden style={styles.week}>
          {WEEKDAYS.map((weekday) => (
            <Text key={weekday} variant="caption" color="muted" style={styles.weekday}>
              {weekday[0]}
            </Text>
          ))}
        </View>
        {monthWeeks(month).map((week, weekIndex) => (
          <View key={weekIndex} style={styles.week}>
            {week.map((date, weekdayIndex) => {
              if (!date) return <View key={weekdayIndex} style={styles.day} />;
              const picked = date === value;
              const pickable = date >= min && date <= today;
              return (
                <Pressable
                  key={weekdayIndex}
                  accessibilityRole="button"
                  // In the name because aria-selected isn't valid on a button, so web may not announce it.
                  accessibilityLabel={`${WEEKDAYS[weekdayIndex]}, ${shortDate(date)}${picked ? ', selected' : ''}`}
                  disabled={!pickable}
                  onPress={() => onPick(date)}
                  style={styles.day}
                >
                  <View style={[styles.circle, picked && styles.picked]}>
                    <Text
                      variant={picked || date === today ? 'bodyStrong' : 'body'}
                      color={picked ? 'onAccent' : date === today ? 'accentText' : pickable ? 'text' : 'muted'}
                      tabular
                    >
                      {Number(date.slice(8))}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </BottomSheet>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    // Into the sheet's padding, so a day is 44pt wide on a 320pt screen too.
    grid: { marginHorizontal: -space.lg },
    week: { flexDirection: 'row' },
    weekday: { flex: 1, textAlign: 'center' },
    day: { flex: 1, minHeight: size.iconButton, alignItems: 'center', justifyContent: 'center' },
    // At least 32: a large text size grows the circle instead of clipping its number.
    circle: {
      minWidth: size.chip,
      minHeight: size.chip,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    picked: { backgroundColor: colors.accent },
  });
