import { StyleSheet, View } from 'react-native';
import { useThemedStyles } from '@/appearance/AppearanceContext';
import { Card } from '@/components/Card';
import { Pressable } from '@/components/Pressable';
import { Text } from '@/components/Text';
import { type Palette, radius, size, space } from '@/theme';

/**
 * One row of radio options, such as Light, Dark or Auto; each choice applies at once. Drawn in Chip's pill and colours,
 * but not a Chip: these are radios, and Chip is a button, so a browser wouldn't say which one is chosen.
 */
export function PillRadios<Value extends string>({
  label,
  options,
  value,
  onChange,
}: {
  /** The group's accessible name. */
  label: string;
  options: readonly { value: Value; label: string }[];
  value: Value;
  onChange: (next: Value) => void;
}) {
  const styles = useThemedStyles(makeStyles);
  return (
    <Card padding="group" accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.group}>
      {options.map((option) => {
        const checked = value === option.value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            aria-checked={checked}
            onPress={() => onChange(option.value)}
            style={styles.option}
          >
            <View style={[styles.pill, checked && styles.pillOn]}>
              <Text variant="label" color={checked ? 'accentText' : 'text'}>
                {option.label}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </Card>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    group: { flexDirection: 'row', gap: space.sm },
    option: { flex: 1, minHeight: size.iconButton, justifyContent: 'center', borderRadius: radius.pill },
    pill: {
      minHeight: size.chip,
      borderRadius: radius.pill,
      backgroundColor: colors.fill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pillOn: { backgroundColor: colors.accentTint },
  });
