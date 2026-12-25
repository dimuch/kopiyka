import type { ReactNode } from 'react';
import type { SavingsGoalEntries } from '@/api/types';
import { LoadError } from '@/components/LoadError';
import { LoadState } from '@/components/LoadState';
import { GOAL_GONE } from '@/data/goalForm';
import type { LoadedGoal } from '@/data/useGoal';
import { space } from '@/theme';

/** What `useGoal` gave: the goal through `children`, or that it's loading, failed or gone. */
export function GoalLoad({
  value,
  error,
  reload,
  children,
}: {
  value: LoadedGoal | null;
  error: boolean;
  reload: () => void;
  children: (goal: SavingsGoalEntries) => ReactNode;
}) {
  return (
    <LoadState
      data={value}
      error={error}
      onRetry={reload}
      loadMessage="Couldn’t load this goal. Check your connection and try again."
      spinnerStyle={{ marginTop: space.xxl }}
    >
      {({ goal }) => (goal ? children(goal) : <LoadError message={GOAL_GONE} />)}
    </LoadState>
  );
}
