import { Platform, type StyleProp, StyleSheet, type ViewStyle } from 'react-native';
import { useColors } from '@/appearance/AppearanceContext';
import { Icon, type IconName } from '@/components/Icon';
import { Pressable } from '@/components/Pressable';
import { radius, size } from '@/theme';

/** A round 44×44 button with only an icon in it. Disabled, the icon turns `faint`; the button doesn't dim. */
export function IconButton({
  icon,
  label,
  onPress,
  tone,
  iconSize,
  disabled,
  'aria-expanded': expanded,
  'aria-selected': selected,
  style,
}: {
  icon: IconName;
  /** The button's accessible name: it has no visible text. */
  label: string;
  onPress: () => void;
  /** The icon's colour: `accent` for the "+" buttons, `muted` for the rest. */
  tone: 'muted' | 'accent';
  /** Budget's 18pt pencil; Icon's own 20 otherwise. */
  iconSize?: number;
  /** Left undefined unless a caller needs it: on iOS even `false` adds `disabled` to accessibilityState. */
  disabled?: boolean;
  /** For a button that opens a menu. */
  'aria-expanded'?: boolean;
  /** For one of a set of buttons that picks a view, like a tab. */
  'aria-selected'?: boolean;
  /** The caller's layout: margins. */
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  // On the web `aria-selected` isn't valid on a button, so browsers drop it; `aria-pressed` is. React Native has no
  // such prop, hence the spread.
  const selectedState = Platform.OS === 'web' ? { 'aria-pressed': selected } : { 'aria-selected': selected };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-expanded={expanded}
      {...selectedState}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, style]}
    >
      <Icon name={icon} size={iconSize} color={disabled ? colors.faint : colors[tone]} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: size.iconButton,
    height: size.iconButton,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
  },
});
