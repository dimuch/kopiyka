import type { ReactNode } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { useThemedStyles } from '@/appearance/AppearanceContext';
import { IconButton } from '@/components/IconButton';
import { PhoneColumn } from '@/components/PhoneColumn';
import { Pressable } from '@/components/Pressable';
import { Text } from '@/components/Text';
import { type Palette, radius, space } from '@/theme';

/** A sheet from the bottom with a title and Close, over the screen; a press above or beside it closes it too. */
export function BottomSheet({
  visible,
  title,
  closeLabel,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  /** What the area above the sheet is called: 'Close category list'. */
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const styles = useThemedStyles(makeStyles);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {/* On web the modal covers the whole window; keep the sheet in the app's column, and close on clicks beside it. */}
      <PhoneColumn onPressOutside={onClose}>
        <View style={styles.backdrop}>
          <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} style={{ flex: 1 }} onPress={onClose} />
          <View accessibilityViewIsModal style={styles.sheet}>
            <View style={styles.handle} />
            <View style={styles.head}>
              <Text variant="title">{title}</Text>
              <IconButton icon="close" label="Close" tone="muted" onPress={onClose} style={styles.close} />
            </View>
            {children}
          </View>
        </View>
      </PhoneColumn>
    </Modal>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: colors.backdrop },
    sheet: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: radius.xl,
      borderTopRightRadius: radius.xl,
      paddingTop: space.sm,
      paddingHorizontal: space.xl,
      paddingBottom: space.xxxl,
      gap: space.lg,
    },
    handle: {
      alignSelf: 'center',
      width: 40,
      height: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.faint,
    },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    close: { marginRight: -space.sm },
  });
