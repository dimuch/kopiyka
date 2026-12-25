import { router } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Animated, type ScrollViewInstance, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useThemedStyles } from '@/appearance/AppearanceContext';
import { useSession } from '@/auth/AuthContext';
import { AddExpenseButton } from '@/components/AddExpenseButton';
import { useCollapsingSummary } from '@/components/CollapsingSummary';
import { useCardStyle } from '@/components/Card';
import { EmptyMonth } from '@/components/EmptyMonth';
import { FigureRow } from '@/components/FigureRow';
import { LoadError } from '@/components/LoadError';
import { LoadState } from '@/components/LoadState';
import { MonthSwitcher } from '@/components/MonthSwitcher';
import { ProgressBar } from '@/components/ProgressBar';
import { ReorderList } from '@/components/ReorderList';
import { ScreenHeader } from '@/components/ScreenHeader';
import { useTabBarRoom } from '@/components/TabBar';
import { Text } from '@/components/Text';
import { TileRow } from '@/components/TileRow';
import { barNote, budgetProgress } from '@/data/budgetProgress';
import { spendingFigures, spentByCategory } from '@/data/monthSummary';
import { tabTitle } from '@/data/tabItems';
import { useCategoryOrder } from '@/data/useCategoryOrder';
import { useMonth } from '@/data/useMonth';
import { eur, kyivMonth, monthName, toCents } from '@/format';
import { type Palette, space } from '@/theme';

export default function Expenses() {
  const styles = useThemedStyles(makeStyles);
  const barRoom = useTabBarRoom();
  const cardStyle = useCardStyle('padded');
  const { ledger } = useSession();
  const [thisMonth] = useState(() => kyivMonth(new Date()));
  const [month, setMonth] = useState(thisMonth);
  const ended = month < thisMonth;
  const { data, error, reload } = useMonth(ledger.ledgerId, month);
  // My order of the month's rows, changed by long-press and drag (brief 092).
  const order = useCategoryOrder(ledger.ledgerId, data?.categories ?? null, reload);
  const [dragging, setDragging] = useState(false);
  const scrollRef = useRef<ScrollViewInstance>(null);

  const ordered = order.categories;
  const rows = useMemo(() => {
    if (!data || !ordered) return null;
    const spent = spentByCategory(data.expenses);
    return ordered.map((category) => {
      const spentCents = spent.get(category.categoryId) ?? 0;
      const planned = toCents(category.plannedEur);
      const progress = budgetProgress(spentCents, planned);
      return { ...category, spent: spentCents, planned, progress, note: barNote(progress) };
    });
  }, [data, ordered]);
  // Null until the month has loaded: €0 would read as "spent nothing".
  const total = rows ? rows.reduce((sum, row) => sum + row.spent, 0) : null;
  const figures = data && total !== null ? spendingFigures(total, data.categories) : null;
  const collapse = useCollapsingSummary();

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      {/* Adding starts from a category's row now (brief 107), so there's no action on the right. */}
      <ScreenHeader
        title={<MonthSwitcher title={tabTitle('expenses')} month={month} onChange={setMonth} />}
        dividerStyle={collapse.dividerStyle}
      />

      <Animated.ScrollView
        {...collapse.scrollProps}
        ref={scrollRef}
        // Ends 16pt above the tab bar, so no row scrolls behind it.
        style={[styles.scroll, { marginBottom: barRoom }]}
        scrollEnabled={!dragging}
        contentContainerStyle={styles.content}
      >
        <Animated.View onLayout={collapse.onCardLayout} style={[cardStyle, styles.card, collapse.cardStyle]}>
          <View
            accessible
            accessibilityLabel={figures?.label ?? `Spent this month, ${error ? 'not available' : 'loading'}`}
            style={styles.figures}
          >
            <FigureRow
              figures={[
                { label: 'Spent', value: figures?.spent },
                { label: 'Budgeted', value: figures?.budgeted },
                { label: 'Remaining', value: figures?.remaining, over: figures?.over },
              ]}
            />
          </View>
        </Animated.View>

        <View style={styles.sectionHead}>
          <Text variant="heading">Categories</Text>
          <Text variant="caption" color="muted">
            spent of planned
          </Text>
        </View>

        <LoadState
          data={rows}
          error={error}
          onRetry={reload}
          loadMessage="Couldn’t load this month. Check your connection and try again."
          spinnerStyle={styles.loading}
        >
          {(rows) => (
            <>
              {rows.length === 0 ? (
                <EmptyMonth
                  text={`No budget for ${monthName(month)} yet`}
                  // An ended month can't be set up any more, so there's nothing to go to (brief 035, Gate A).
                  action={
                    ended
                      ? undefined
                      : {
                          label: 'Go to Budget',
                          onPress: () => router.navigate({ pathname: '/budget', params: { month } }),
                          busy: false,
                        }
                  }
                />
              ) : (
                <>
                  {order.failed && (
                    <LoadError message="Couldn’t save the order. Check your connection and try again." />
                  )}
                  <ReorderList
                    items={rows}
                    keyOf={(row) => row.categoryId}
                    onMove={order.move}
                    disabled={order.saving}
                    onDragChange={setDragging}
                    scrollRef={scrollRef}
                    renderRow={(row, drag) => (
                      <TileRow
                        tileKey={row.techName}
                        name={row.displayName}
                        icon={row.icon}
                        amount={eur(row.spent)}
                        amountNote={`of ${eur(row.planned)}`}
                        label={
                          `${row.displayName}, ${eur(row.spent)} of ${eur(row.planned)} spent` +
                          (row.note ? `, ${row.note.words}` : '')
                        }
                        onPress={() =>
                          router.push({
                            pathname: '/category/[categoryId]',
                            params: { categoryId: row.categoryId, month },
                          })
                        }
                        drag={drag}
                        // An ended month takes no new expenses.
                        action={ended ? null : <AddExpenseButton categoryId={row.categoryId} />}
                      >
                        <ProgressBar fill={row.progress.fill} state={row.progress.state} />
                        {/* The bar's colour in words, so colour is never the only signal (briefs 107 and 105): red
                            "€9 over" is 5.3:1 on light `surface` and 7.8:1 on dark; "€5 left" in `cautionText` is
                            5.3:1 and 11.2:1, where light's yellow bar is only 1.3:1. */}
                        {row.note && (
                          <Text variant="captionMedium" color={row.note.color} tabular>
                            {row.note.words}
                          </Text>
                        )}
                      </TileRow>
                    )}
                  />
                </>
              )}
            </>
          )}
        </LoadState>
      </Animated.ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: space.xl, paddingTop: space.xl },
    // Out to the screen's edges, with the gutter inside, so the scroll view doesn't clip the cards' side shadows.
    scroll: { marginHorizontal: -space.xl },
    content: { gap: space.lg, paddingTop: space.xs, paddingHorizontal: space.xl },
    loading: { marginTop: space.xxl },
    card: { gap: space.sm },
    // Spread across the card's full width, as on Budget: Spent at the left, Budgeted centred, Remaining at the right.
    figures: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
    sectionHead: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      paddingHorizontal: space.xs,
    },
  });
