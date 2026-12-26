import { StyleSheet, View } from 'react-native';
import type { Category } from '@/api/types';
import { BottomSheet } from '@/components/BottomSheet';
import { CategoryTile } from '@/components/CategoryTile';
import { Chip } from '@/components/Chip';
import { Text } from '@/components/Text';
import { space } from '@/theme';

interface Props {
  visible: boolean;
  categories: Category[];
  onPick: (category: Category) => void;
  onClose: () => void;
}

/** "All categories" bottom sheet from the Add expense design. */
export function CategorySheet({ visible, categories, onPick, onClose }: Props) {
  return (
    <BottomSheet visible={visible} title="All categories" closeLabel="Close category list" onClose={onClose}>
      <Text variant="caption" color="muted">
        Your pick takes the last spot in the quick row.
      </Text>
      <View style={styles.grid}>
        {categories.map((category) => (
          <Chip
            key={category.categoryId}
            label={category.displayName}
            leading={
              <CategoryTile techName={category.techName} label={category.displayName} icon={category.icon} size={28} />
            }
            onPress={() => onPick(category)}
            style={styles.item}
          />
        ))}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  // The 44pt touch areas meet, 12pt between the pills.
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm },
  item: { width: '48.5%' },
});
