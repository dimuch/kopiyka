import type { SavingsGoal } from '@/api/types';
import { normalizeName } from '@/data/categoryName';
import { normalizePlanned } from '@/format';

/** A savings goal's fields as the API takes them: `starting` in EUR ('12.50', ≥ 0), and an icon key or null for the letter. */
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
