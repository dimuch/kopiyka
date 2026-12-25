import { useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { useColors, useThemedStyles } from '@/appearance/AppearanceContext';
import { CATEGORY_ICON_THEMES, findCategoryIcon } from '@/components/categoryIcons';
import { Icon, StrokeIcon } from '@/components/Icon';
import { Pressable } from '@/components/Pressable';
import { Text } from '@/components/Text';
import { fieldStyle } from '@/components/TextField';
import { type Palette, radius, size, space } from '@/theme';

/** The drawn icon inside a 44pt cell. */
const ICON_SIZE = 22;
/** The chosen icon in the field: Icon's own default size, like the chevron beside it. */
const FIELD_ICON_SIZE = 20;

/** A form's Icon field, for a category or a savings goal: the chosen icon's name, opening the picker under it. */
export function CategoryIconField({
  value,
  onChange,
  disabled,
  hint,
}: {
  value: string | null;
  onChange: (icon: string | null) => void;
  disabled: boolean;
  /** A line under the label. */
  hint?: string;
}) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const [picking, setPicking] = useState(false);
  const chosen = findCategoryIcon(value);
  return (
    <View style={styles.field}>
      <Text variant="label" color="muted">
        Icon
      </Text>
      {hint ? (
        <Text variant="labelRegular" color="muted">
          {hint}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Icon: ${chosen?.label ?? 'Letter'}`}
        aria-expanded={picking}
        disabled={disabled}
        onPress={() => {
          Keyboard.dismiss();
          setPicking(!picking);
        }}
        style={styles.input}
      >
        <View style={styles.choice}>
          {chosen ? <StrokeIcon paths={chosen.paths} size={FIELD_ICON_SIZE} color={colors.text} /> : null}
          <Text variant="input">{chosen?.label ?? 'Letter'}</Text>
        </View>
        <Icon name="down" color={colors.muted} />
      </Pressable>
      {picking ? (
        <CategoryIconPicker
          value={value}
          disabled={disabled}
          onChange={(picked) => {
            onChange(picked);
            setPicking(false);
          }}
        />
      ) : null}
    </View>
  );
}

/**
 * Brief 114: a category's icon as one radio group: "Letter" (no icon), then each theme's icons in a wrap grid, the
 * chosen one on the accent tint. Radios like AppearancePicker's, so a screen reader says "Dog, radio button, selected".
 */
function CategoryIconPicker({
  value,
  onChange,
  disabled,
}: {
  value: string | null;
  onChange: (icon: string | null) => void;
  disabled: boolean;
}) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  // A key this build doesn't draw (a newer API's) checks no radio: the tile shows the letter, and saving untouched
  // keeps the key, as changedFields sends only a change.
  const letterChecked = value === null;
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Icon" style={styles.group}>
      <Pressable
        accessibilityRole="radio"
        accessibilityLabel="Letter, no icon"
        aria-checked={letterChecked}
        disabled={disabled}
        onPress={() => onChange(null)}
        style={styles.letterTouch}
      >
        <View style={[styles.letter, letterChecked ? styles.on : null]}>
          <Text variant="label" color={letterChecked ? 'accentText' : 'text'}>
            Letter
          </Text>
        </View>
      </Pressable>
      {CATEGORY_ICON_THEMES.map((theme) => (
        <View key={theme.title} style={styles.theme}>
          <Text variant="label" color="muted">
            {theme.title}
          </Text>
          <View style={styles.grid}>
            {theme.icons.map((icon) => {
              const checked = value === icon.key;
              return (
                <Pressable
                  key={icon.key}
                  accessibilityRole="radio"
                  accessibilityLabel={icon.label}
                  aria-checked={checked}
                  disabled={disabled}
                  onPress={() => onChange(icon.key)}
                  style={[styles.cell, checked ? styles.on : null]}
                >
                  <StrokeIcon paths={icon.paths} size={ICON_SIZE} color={checked ? colors.accentText : colors.text} />
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    field: { gap: space.sm },
    input: { ...fieldStyle(colors), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    choice: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    group: { gap: space.lg },
    letterTouch: { alignSelf: 'flex-start', minHeight: size.iconButton, justifyContent: 'center' },
    letter: {
      minHeight: size.chip,
      borderRadius: radius.pill,
      backgroundColor: colors.fill,
      paddingHorizontal: space.lg,
      justifyContent: 'center',
    },
    theme: { gap: space.sm },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
    cell: {
      width: size.iconButton,
      height: size.iconButton,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    on: { backgroundColor: colors.accentTint },
  });
