import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { MonthIncome } from '@/api/types';
import { useThemedStyles } from '@/appearance/AppearanceContext';
import { useSession } from '@/auth/AuthContext';
import { useCardStyle } from '@/components/Card';
import { EmptyMonth } from '@/components/EmptyMonth';
import { IconButton } from '@/components/IconButton';
import { LoadError } from '@/components/LoadError';
import { LoadState } from '@/components/LoadState';
import { MonthSwitcher } from '@/components/MonthSwitcher';
import { Pressable } from '@/components/Pressable';
import { ScreenHeader } from '@/components/ScreenHeader';
import { useTabBarRoom } from '@/components/TabBar';
import { Text } from '@/components/Text';
import { copyPreviousIncome } from '@/data/income';
import { earnedText, incomeYearTotal } from '@/data/monthSummary';
import { tabTitle } from '@/data/tabItems';
import { useCopyPrevious } from '@/data/useCopyPrevious';
import { useIncome } from '@/data/useIncome';
import { useSummary } from '@/data/useSummary';
import { useRouteMonth } from '@/data/useRouteMonth';
import { eur, monthName, shiftMonth, toCents } from '@/format';
import { usePushOnce } from '@/pushOnce';
import { type Palette, space } from '@/theme';

/**
 * A month's income items from every member, and their total after savings (briefs 059, 150); under them, the year's
 * from January through that month (brief 138). The month lives in the route (`/income?month=2026-11`), like the Budget
 * tab's.
 */
export default function Income() {
  const styles = useThemedStyles(makeStyles);
  const barRoom = useTabBarRoom();
  const rowCard = useCardStyle('none');
  const pushOnce = usePushOnce();
  const { ledger } = useSession();
  const { month, thisMonth, setMonth } = useRouteMonth();
  const { value, error, reload } = useIncome(ledger.ledgerId, month);
  const ended = month < thisMonth;
  const previousMonth = shiftMonth(month, -1);
  const previous = useIncome(ledger.ledgerId, previousMonth);
  const yearNumber = month.slice(0, 4);
  const year = useSummary(ledger.ledgerId, { from: `${yearNumber}-01`, to: month });

  // Budget's copy flow (brief 035), for income (brief 061).
  const { busy, note, hideCopy, startCopy } = useCopyPrevious({
    ledgerId: ledger.ledgerId,
    month,
    copy: copyPreviousIncome,
    current: value,
    reload,
    // A refused copy means the previous month changed elsewhere, and the year's total counts it too.
    reloadPrevious: () => {
      previous.reload();
      year.reload();
    },
  });
  const canCopy = !ended && !!previous.value?.items.length && !hideCopy;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScreenHeader
        title={<MonthSwitcher title={tabTitle('income')} month={month} onChange={setMonth} />}
        trailing={
          // Like Budget's "+"; an ended month can't change, and nothing shows before the month loads.
          value && !ended ? (
            <IconButton
              icon="plus"
              label={`Add income to ${monthName(month)}`}
              tone="accent"
              onPress={() => pushOnce({ pathname: '/income-item', params: { month } })}
            />
          ) : null
        }
      />

      <ScrollView style={[styles.scroll, { marginBottom: barRoom }]} contentContainerStyle={styles.content}>
        <LoadState
          data={value}
          error={error}
          onRetry={() => {
            reload();
            year.reload();
          }}
          loadMessage="Couldn’t load this month’s income. Check your connection and try again."
          spinnerStyle={styles.loading}
        >
          {(income) => (
            <>
              {/* Also with savings but no income yet: the total is then below zero, as on Home and Budget. */}
              {(income.items.length > 0 || earnedText(income)) && <MonthTotal income={income} />}
              {income.items.length === 0 ? (
                <>
                  <EmptyMonth
                    text={`No income for ${monthName(month)} yet`}
                    action={
                      canCopy
                        ? { label: `Copy ${monthName(previousMonth)}’s income`, onPress: startCopy, busy }
                        : undefined
                    }
                    note={note}
                  />
                  {!ended && !previous.value && previous.error && (
                    <LoadError
                      message={`Couldn’t check ${monthName(previousMonth)}’s income. Check your connection and try again.`}
                      onRetry={previous.reload}
                    />
                  )}
                </>
              ) : (
                <View style={styles.list}>
                  {income.items.map((item) => {
                    const amount = eur(toCents(item.amountEur));
                    const label = `${item.title}, ${amount}, added by ${item.addedBy}`;
                    const style = [rowCard, styles.row];
                    const content = (
                      <>
                        <View style={styles.rowText}>
                          <Text variant="bodyMedium">{item.title}</Text>
                          <Text variant="caption" color="muted">
                            Added by {item.addedBy}
                          </Text>
                        </View>
                        <Text variant="amount">{amount}</Text>
                      </>
                    );
                    // An ended month can't change, so its rows aren't buttons; either way, one stop for screen
                    // readers instead of three.
                    return ended ? (
                      <View key={item.incomeId} accessible accessibilityLabel={label} style={style}>
                        {content}
                      </View>
                    ) : (
                      <Pressable
                        key={item.incomeId}
                        accessibilityRole="button"
                        accessibilityLabel={label}
                        accessibilityHint="Edits the item"
                        onPress={() =>
                          pushOnce({ pathname: '/income-item', params: { month, incomeId: item.incomeId } })
                        }
                        style={style}
                      >
                        {content}
                      </Pressable>
                    );
                  })}
                </View>
              )}
              {/* After a failed refetch the error alone, rather than a total that may be out of date. */}
              <LoadState
                data={year.error ? null : year.summary}
                error={year.error}
                onRetry={year.reload}
                loadMessage={`Couldn’t load the total for ${yearNumber}. Check your connection and try again.`}
                spinnerStyle={null}
              >
                {(summary) => {
                  const total = incomeYearTotal(month, summary.months, income);
                  return (
                    total && (
                      <View accessible accessibilityLabel={total.label} style={[styles.sectionHead, styles.yearTotal]}>
                        <Text variant="heading">{total.title}</Text>
                        <Text variant="heading" color={total.over ? 'danger' : 'text'} tabular>
                          {total.amount}
                        </Text>
                      </View>
                    )
                  );
                }}
              </LoadState>
            </>
          )}
        </LoadState>
      </ScrollView>
    </SafeAreaView>
  );
}

/** The month's income after savings; when some was saved, also what was earned and what went to savings (brief 150). */
function MonthTotal({ income }: { income: MonthIncome }) {
  const styles = useThemedStyles(makeStyles);
  const totalCents = toCents(income.incomeAfterSavingsEur);
  const total = eur(totalCents);
  const earned = earnedText(income);
  return (
    <View style={styles.monthTotal}>
      <View style={styles.sectionHead}>
        <Text variant="heading">Income</Text>
        <View accessible accessibilityLabel={`Total ${total}`}>
          {/* The month's total, as big and bold as the heading beside it (brief 107). */}
          <Text variant="heading" color={totalCents < 0 ? 'danger' : 'text'} tabular>
            {total}
          </Text>
        </View>
      </View>
      {earned && (
        <Text variant="caption" color="muted" tabular style={styles.earned}>
          {earned}
        </Text>
      )}
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: space.xl, paddingTop: space.xl },
    // Out to the screen's edges, with the gutter inside, so the scroll view doesn't clip the cards' side shadows.
    scroll: { marginHorizontal: -space.xl },
    // The 8pt under the last card keeps its shadow from being cut at the scroll view's edge.
    content: { gap: space.lg, paddingTop: space.xs, paddingBottom: space.sm, paddingHorizontal: space.xl },
    loading: { marginTop: space.xxl },
    sectionHead: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      paddingHorizontal: space.xs,
    },
    monthTotal: { gap: space.xxs },
    earned: { paddingHorizontal: space.xs },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.md,
      paddingVertical: space.md,
      paddingHorizontal: space.md,
    },
    list: { gap: space.sm },
    rowText: { flex: 1, gap: space.xxs },
    // Added to `sectionHead`, so the year's total matches the Income heading; the divider is brief 138's.
    yearTotal: { borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: space.md },
  });
