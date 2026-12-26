import { StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { Chip } from '@/components/Chip';
import { DateField } from '@/components/DateField';
import { addDays } from '@/format';
import { space } from '@/theme';

interface Props {
  /** 'YYYY-MM-DD' */
  value: string;
  /** The latest pickable date, also the Today chip; Yesterday is the day before. */
  today: string;
  /** The earliest pickable date; a chip before it isn't shown (brief 041). */
  min: string;
  onChange: (date: string) => void;
  /** Read-only: the field can't open and the chips are hidden (brief 041). */
  disabled?: boolean;
}

/** Each control's share of the row, near the length of its text. A hidden chip's share goes to the others. */
const SHARE = { date: 45, today: 25, yesterday: 30 };

/** The narrowest window where each label fits its exact share. */
const SHARES_FIT_FROM = 360;

/** The date field with Today and Yesterday shortcuts. */
export function DateChips({ value, today, min, onChange, disabled = false }: Props) {
  const { fontScale, width: windowWidth } = useWindowDimensions();
  // On a narrower phone or with larger text, each control starts from its own width and shares only the space left, so
  // the date and "Yesterday" aren't cut.
  const exact = windowWidth >= SHARES_FIT_FROM && fontScale <= 1;
  const width = (share: number): ViewStyle => ({
    flexGrow: share,
    flexShrink: 1,
    flexBasis: exact ? 0 : 'auto',
    minWidth: 0,
  });
  const chips = [
    { label: 'Today', value: today, share: SHARE.today },
    { label: 'Yesterday', value: addDays(today, -1), share: SHARE.yesterday },
  ].filter((chip) => !disabled && chip.value >= min);
  return (
    <View style={styles.row}>
      <DateField
        value={value}
        onChange={onChange}
        min={min}
        today={today}
        label="Date"
        disabled={disabled}
        style={width(SHARE.date)}
      />
      {chips.map((chip) => (
        <Chip
          key={chip.label}
          label={chip.label}
          selected={value === chip.value}
          onPress={() => onChange(chip.value)}
          style={width(chip.share)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
