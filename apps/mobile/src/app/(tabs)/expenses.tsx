import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Animated, type ScrollViewInstance, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useThemedStyles } from '@/appearance/AppearanceContext';
import { useSession } from '@/auth/AuthContext';
import { AddExpenseButton } from '@/components/AddExpenseButton';
import { useCollapsingSummary } from '@/components/CollapsingSummary';
import { useCardStyle } from '@/components/Card';
import { EmptyMonth } from '@/components/EmptyMonth';
import { IconButton } from '@/components/IconButton';
import { LoadError } from '@/components/LoadError';
import { LoadState } from '@/components/LoadState';
import { MonthSwitcher } from '@/components/MonthSwitcher';
import { ProgressBar } from '@/components/ProgressBar';
import { ReorderList } from '@/components/ReorderList';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SpendingFigures } from '@/components/SpendingFigures';
import { useTabBarRoom } from '@/components/TabBar';
import { Text } from '@/components/Text';
import { TileRow } from '@/components/TileRow';
import { UndoToast, useToastRoom } from '@/components/UndoToast';
import { barNote, budgetProgress } from '@/data/budgetProgress';
import { expenseCount, type ExpenseDay, expenseDays, spendingFigures, spentByCategory } from '@/data/monthSummary';
import { tabTitle } from '@/data/tabItems';
import { useUndoOffer } from '@/data/undo';
import { useCategoryOrder } from '@/data/useCategoryOrder';
import { useMonth } from '@/data/useMonth';
import { dayLabel, eur, kyivMonth, monthName, toCents } from '@/format';
import { parseMonthParam } from '@/linkParams';
import { usePushOnce } from '@/pushOnce';
import { type Palette, space } from '@/theme';

/** How Expenses shows a month (brief 143): its categories, or every expense by day. */
type ExpensesView = 'categories' | 'list';

/**
 * A month's spending. The month lives in the route (`/expenses?month=2026-11`), like Budget's, so Home can open it on a
 * month.
 */
export default function Expenses() {
  const styles = useThemedStyles(makeStyles);
  const barRoom = useTabBarRoom();
  const toastRoom = useToastRoom();
  const cardStyle = useCardStyle('padded');
  const { ledger } = useSession();
  const params = useLocalSearchParams<{ month?: string | string[] }>();
  const [thisMonth] = useState(() => kyivMonth(new Date()));
  // A missing or malformed month opens the current one.
  const month = parseMonthParam(params.month) ?? thisMonth;
  const ended = month < thisMonth;
  // Categories on a fresh start; the choice isn't remembered between them.
  const [view, setView] = useState<ExpensesView>('categories');
  const { data, error, reload } = useMonth(ledger.ledgerId, month);
  // An expense deleted from the list comes back here.
  const toast = useUndoOffer(reload);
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
  const days = useMemo(() => (data ? expenseDays(data.expenses, data.categories) : null), [data]);
  // Null until the month has loaded: €0 would read as "spent nothing".
  const total = rows ? rows.reduce((sum, row) => sum + row.spent, 0) : null;
  const figures = data && total !== null ? spendingFigures(total, data.categories) : null;
  const collapse = useCollapsingSummary();

  // The arrows work from far down the page, and during a fling iOS can keep that position when the new month is shorter.
  // Home's card can change the month too, while this tab is hidden, where scrolling does nothing on web: so this waits
  // for focus. Coming back to the same month keeps its place.
  const scrolledMonth = useRef(month);
  useFocusEffect(
    useCallback(() => {
      if (scrolledMonth.current === month) return;
      scrolledMonth.current = month;
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    }, [month]),
  );

  // Neither changes anything while a row is held: its list would unmount without ending the drag, and the page would
  // stay unscrollable.
  function changeMonth(next: string) {
    if (dragging) return;
    router.setParams({ month: next });
  }

  function changeView(next: ExpensesView) {
    if (dragging) return;
    setView(next);
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      {/* Adding starts from a category's row now (brief 107), so there's no action on the right. */}
      <ScreenHeader
        title={<MonthSwitcher title={tabTitle('expenses')} month={month} onChange={changeMonth} />}
        dividerStyle={collapse.dividerStyle}
      />

      <Animated.ScrollView
        {...collapse.scrollProps}
        ref={scrollRef}
        // Ends 16pt above the tab bar, or above the Undo bar while it shows, so no row scrolls behind either.
        style={[styles.scroll, { marginBottom: toast.offer ? toastRoom : barRoom }]}
        scrollEnabled={!dragging}
        contentContainerStyle={styles.content}
      >
        <Animated.View onLayout={collapse.onCardLayout} style={[cardStyle, styles.card, collapse.cardStyle]}>
          <SpendingFigures
            figures={figures}
            pendingLabel={`Spent this month, ${error ? 'not available' : 'loading'}`}
          />
        </Animated.View>

        <View style={styles.sectionHead}>
          <View style={styles.sectionText}>
            <Text variant="heading">{view === 'list' ? 'All expenses' : 'Categories'}</Text>
            <Text variant="caption" color="muted" tabular>
              {view === 'categories'
                ? 'spent of planned'
                : days
                  ? expenseCount(days.reduce((count, day) => count + day.rows.length, 0))
                  : '—'}
            </Text>
          </View>
          <View style={styles.views}>
            <IconButton
              icon="categories"
              label="Categories view"
              tone={view === 'categories' ? 'accent' : 'muted'}
              aria-selected={view === 'categories'}
              onPress={() => changeView('categories')}
            />
            <IconButton
              icon="list"
              label="List view"
              tone={view === 'list' ? 'accent' : 'muted'}
              aria-selected={view === 'list'}
              onPress={() => changeView('list')}
            />
          </View>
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
              ) : view === 'list' ? (
                days && <ExpenseList days={days} month={month} />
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
      {toast.offer ? <UndoToast offer={toast.offer} onUndo={toast.restore} /> : null}
    </SafeAreaView>
  );
}

/** Every expense of the month, newest first, under a heading per day (briefs 143, 144). */
function ExpenseList({ days, month }: { days: ExpenseDay[]; month: string }) {
  const styles = useThemedStyles(makeStyles);
  const pushOnce = usePushOnce();
  if (days.length === 0) return <EmptyMonth text={`No expenses in ${monthName(month)}.`} />;
  return (
    <View style={styles.days}>
      {days.map((day) => (
        <View key={day.date} style={styles.day}>
          <View style={styles.dayHead}>
            <Text variant="caption" color="muted">
              {dayLabel(day.date)}
            </Text>
            <Text variant="labelRegular" color="muted" tabular>
              {eur(day.totalCents)}
            </Text>
          </View>
          {day.rows.map((row) => (
            <TileRow
              key={row.expenseId}
              tileKey={row.techName}
              tileLabel={row.category}
              name={row.name}
              icon={row.icon}
              amount={eur(row.amountCents)}
              label={row.label}
              onPress={() => pushOnce({ pathname: '/expense', params: { expenseId: row.expenseId } })}
            >
              <Text variant="caption" color="muted" tabular>
                {row.detail}
              </Text>
            </TileRow>
          ))}
        </View>
      ))}
    </View>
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
    sectionHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      paddingHorizontal: space.xs,
    },
    // Larger text wraps in its own column instead of running under the buttons.
    sectionText: { flex: 1, gap: space.xxs },
    views: { flexDirection: 'row' },
    // The 8pt under the last card keeps its shadow from being cut at the scroll view's edge; ReorderList has its own.
    days: { gap: space.lg, paddingBottom: space.sm },
    // As on a category's page.
    day: { gap: space.sm },
    dayHead: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      paddingHorizontal: space.xs,
    },
  });
