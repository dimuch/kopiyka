import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useThemedStyles } from '@/appearance/AppearanceContext';
import { useSession } from '@/auth/AuthContext';
import { HomeCards } from '@/components/HomeCards';
import { MonthSwitcher } from '@/components/MonthSwitcher';
import { Text } from '@/components/Text';
import { UndoToast } from '@/components/UndoToast';
import { moneyCards } from '@/data/homeCards';
import { tabTitle } from '@/data/tabItems';
import { useUndoOffer } from '@/data/undo';
import { useIncome } from '@/data/useIncome';
import { useMonth } from '@/data/useMonth';
import { kyivMonth } from '@/format';
import { type Palette, space } from '@/theme';

/** The demo's Home: a month's three money cards, and the Undo bar a category's removal comes back to. */
export default function DemoHome() {
  const styles = useThemedStyles(makeStyles);
  const { ledger } = useSession();
  const [month, setMonth] = useState(() => kyivMonth(new Date()));
  const { data, error, reload } = useMonth(ledger.ledgerId, month);
  const income = useIncome(ledger.ledgerId, month);
  const toast = useUndoOffer(reload);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.header}>
        <Text variant="title">Kopiyka</Text>
        <MonthSwitcher title={tabTitle('index')} month={month} onChange={setMonth} />
      </View>
      <HomeCards cards={moneyCards({ data, error }, income)} month={month} />
      {toast.offer ? <UndoToast offer={toast.offer} onUndo={toast.restore} /> : null}
    </SafeAreaView>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.bg,
      paddingHorizontal: space.xl,
      paddingTop: space.xl,
      gap: space.lg,
    },
    header: { alignItems: 'center', gap: space.xxs },
  });
