import type { SavingsGoal } from '@/api/types';
import { normalizeName } from '@/data/categoryName';
import { balanceText } from '@/data/savingsFigures';
import { normalizePlanned, toCents } from '@/format';

/** A goal's fields as the API takes them: `starting` in EUR ('12.50', ≥ 0), and an icon key or null for the letter. */
export interface GoalFields {
  name: string;
  starting: string;
  icon: string | null;
}

/**
 * The typed name and starting amount as the API takes them, or what to tell the user. A blank amount is €0 in a new
 * goal; when editing it's refused, so clearing the field can't wipe the amount (as a category's plan).
 */
export function checkGoal(
  nameText: string,
  startingText: string,
  editing: boolean,
): Omit<GoalFields, 'icon'> | { error: string } {
  const name = normalizeName(nameText);
  if (name === null) return { error: 'A name needs 1 to 40 characters.' };
  const starting = !editing && startingText.trim() === '' ? '0.00' : normalizePlanned(startingText);
  if (starting === null) return { error: 'Enter an amount in euros, like 120 or 120.50.' };
  return { name, starting };
}

/** The checked fields that differ from the goal: saving only these leaves what a member changed meanwhile alone. */
export function changedGoalFields(
  fields: GoalFields,
  current: Pick<SavingsGoal, 'name' | 'startingEur' | 'icon'>,
): Partial<GoalFields> {
  return {
    ...(fields.name !== current.name && { name: fields.name }),
    ...(fields.starting !== current.startingEur && { starting: fields.starting }),
    ...(fields.icon !== current.icon && { icon: fields.icon }),
  };
}

/** What the form says for a goal that was deleted meanwhile, or never was in this ledger. */
export const GOAL_GONE = 'This goal isn’t there any more.';

/**
 * What deleting a goal with money in it, or short of it, takes away (brief 145). If its balance reaches €0 while this
 * shows, the API keeps its past figures instead; Undo works either way.
 */
export function deleteGoalWarning({ name, balanceEur }: Pick<SavingsGoal, 'name' | 'balanceEur'>): {
  title: string;
  body: string;
} {
  const cents = toCents(balanceEur);
  const balance = balanceText(cents);
  return {
    title: `Delete “${name}”?`,
    body:
      `${cents < 0 ? `It’s ${balance}` : `It holds ${balance}`}. ` +
      'The goal and the money added to it disappear from every month, ended ones too. ' +
      'Expenses paid from it stay, but no longer name it. You can undo right after.',
  };
}

/** The text for a refused change to a goal; null for a failure that trying again may fix. */
export function goalRefusedText(code: string | null): string | null {
  if (code === 'not_found') return GOAL_GONE;
  // It holds money, or is short of it.
  if (code === 'goal_not_empty') return 'This goal can’t be deleted until its balance is €0.';
  return null;
}
