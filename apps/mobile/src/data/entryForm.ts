import { GOAL_GONE } from '@/data/goalForm';
import { monthEndedText } from '@/data/monthEnded';
import { monthName } from '@/format';

/** What the form says for an entry that was deleted meanwhile, or whose goal was. */
export const ENTRY_GONE = 'This entry isn’t there any more.';

/** The form's line for an entry of an ended 'YYYY-MM' month (brief 146). */
export function endedEntryText(month: string): string {
  return `${monthName(month)} has ended, so this entry can only be deleted.`;
}

/**
 * The text for a refused save or deletion of an entry dated in a 'YYYY-MM' month; null for a failure that says nothing
 * more. When adding, what can be gone is the goal.
 */
export function entryRefusedText(code: string | null, month: string, adding: boolean): string | null {
  if (code === 'not_found') return adding ? GOAL_GONE : ENTRY_GONE;
  if (code === 'month_ended') return monthEndedText(month);
  if (code === 'date_in_future') return 'That date is in the future.';
  if (code === 'rate_unavailable') return 'The NBU rate for that day isn’t available. Try again later.';
  return null;
}
