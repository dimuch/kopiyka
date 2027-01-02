import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useThemedStyles } from '@/appearance/AppearanceContext';
import { useSession } from '@/auth/AuthContext';
import { HomeCards } from '@/components/HomeCards';
import { MonthSwitcher } from '@/components/MonthSwitcher';
import { PendingInvites } from '@/components/PendingInvites';
import { useTabBarRoom } from '@/components/TabBar';
import { Text } from '@/components/Text';
import { UndoToast, useToastRoom } from '@/components/UndoToast';
import { moneyCards } from '@/data/homeCards';
import { useInvites } from '@/data/invites';
import { savingsCard } from '@/data/savingsFigures';
import { tabTitle } from '@/data/tabItems';
import { useUndoOffer } from '@/data/undo';
import { useIncome } from '@/data/useIncome';
import { useMonth } from '@/data/useMonth';
import { useSavings } from '@/data/useSavings';
import { kyivMonth } from '@/format';
import { type Palette, space } from '@/theme';

export default function Home() {
  const styles = useThemedStyles(makeStyles);
  const { ledger } = useSession();
  const [month, setMonth] = useState(() => kyivMonth(new Date()));
  // No error block: the cards still navigate, and the figures stay "—" until a load succeeds.
  const { data, error, reload } = useMonth(ledger.ledgerId, month);
  // The month's income from every member (brief 061); it loads and fails on its own, beside the month.
  const income = useIncome(ledger.ledgerId, month);
  // Its total is what was saved by the month's end.
  const savings = useSavings(ledger.ledgerId, month);
  // Shown as they load, with no loading or error block, like the figures.
  const invites = useInvites();
  // A restore changes the month's figures, what's saved if a savings goal paid the expense, and the income if it brings
  // savings back (brief 150).
  const toast = useUndoOffer(() => {
    reload();
    income.reload();
    savings.reload();
  });
  const barRoom = useTabBarRoom();
  const toastRoom = useToastRoom();

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.header}>
        {/* The user's own label for the open ledger, once they've set one (brief 056). */}
        <Text variant="title" numberOfLines={2} style={styles.name}>
          {ledger.label ?? 'Kopiyka'}
        </Text>
        <MonthSwitcher title={tabTitle('index')} month={month} onChange={setMonth} />
      </View>
      {/* Invites and larger text can push the cards under the tab bar. */}
      <ScrollView
        style={[styles.scroll, { marginBottom: toast.offer ? toastRoom : barRoom }]}
        contentContainerStyle={styles.content}
      >
        <PendingInvites
          invites={invites.invites ?? []}
          busyId={invites.busyId}
          failure={invites.failure}
          onAccept={invites.accept}
          onDecline={invites.decline}
        />
        <HomeCards cards={[...moneyCards({ data, error }, income), savingsCard(savings)]} month={month} />
      </ScrollView>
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
    name: { textAlign: 'center' },
    // Out to the screen's edges, with the gutter inside, so the scroll view doesn't clip the cards' shadows.
    scroll: { marginHorizontal: -space.xl },
    // The room above and below keeps the shadows from being cut at the scroll view's edges.
    content: { gap: space.lg, paddingTop: space.xs, paddingBottom: space.sm, paddingHorizontal: space.xl },
  });
