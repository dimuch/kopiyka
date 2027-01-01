import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useColors, useThemedStyles } from '@/appearance/AppearanceContext';
import { useCardStyle } from '@/components/Card';
import { Icon, type IconName } from '@/components/Icon';
import { Pressable } from '@/components/Pressable';
import { Text } from '@/components/Text';
import { type Palette, space } from '@/theme';

export interface HomeCard {
  title: string;
  /** The card's tab, as a path. */
  href: string;
  icon: IconName;
  figure: string | null;
  failed: boolean;
}

/**
 * Home's cards, one per row, each opening its tab on `month`; a null figure shows "—", read as loading or, if
 * `failed`, not available.
 */
export function HomeCards({ cards, month }: { cards: readonly HomeCard[]; month: string }) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const cardStyle = useCardStyle('padded');
  return (
    <View style={styles.list}>
      {cards.map((card) => (
        <Pressable
          key={card.title}
          accessibilityRole="button"
          accessibilityLabel={`${card.title}, ${card.figure ?? (card.failed ? 'not available' : 'loading')}`}
          onPress={() => router.navigate({ pathname: card.href, params: { month } })}
          style={[cardStyle, styles.card]}
        >
          <Icon name={card.icon} color={colors.accent} size={24} />
          <Text variant="bodyMedium">{card.title}</Text>
          <Text
            numberOfLines={1}
            variant="title"
            color={card.figure === null ? 'muted' : 'text'}
            tabular
            style={styles.figure}
          >
            {card.figure ?? '—'}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    list: { gap: space.sm },
    card: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    // Takes what the name leaves, so a long figure is cut before the name is.
    figure: { flex: 1, textAlign: 'right' },
  });
