import { useState } from 'react';
import { Keyboard, type StyleProp, View, type ViewStyle } from 'react-native';
import { useColors } from '@/appearance/AppearanceContext';
import { CalendarSheet } from '@/components/CalendarSheet';
import { Chip } from '@/components/Chip';
import { Icon } from '@/components/Icon';
import { numericDate } from '@/format';

interface Props {
  value: string; // 'YYYY-MM-DD'
  onChange: (date: string) => void;
  /** The earliest pickable date (brief 041). */
  min: string;
  /** The latest pickable date. */
  today: string;
  label: string;
  /** Shown but not changeable (an ended month's expense, brief 041). */
  disabled?: boolean;
  /** Its width in the row. */
  style?: StyleProp<ViewStyle>;
}

/** A chip with '13/10/2026' and a calendar icon at its end on every platform; tapping it opens the app's calendar. */
export function DateField({ value, onChange, min, today, label, disabled = false, style }: Props) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  return (
    <View style={style}>
      <Chip
        label={numericDate(value)}
        trailing={<Icon name="calendar" size={18} color={colors.text} />}
        accessibilityLabel={`${label}, ${numericDate(value)}`}
        disabled={disabled}
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
      />
      <CalendarSheet
        visible={open}
        value={value}
        min={min}
        today={today}
        onClose={() => setOpen(false)}
        onPick={(date) => {
          setOpen(false);
          // The forms drop the saved other-currency amount on a change, so picking the same day isn't one.
          if (date !== value) onChange(date);
        }}
      />
    </View>
  );
}
